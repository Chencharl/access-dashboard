# =============================================================================
# 04_export.R — run the rules engine, the SQL worklists, and export the
# dashboard data (web/public/data/*.json) plus Excel-friendly CSVs (outputs/).
# =============================================================================
suppressPackageStartupMessages({ library(dplyr); library(tidyr); library(readr); library(purrr);
  library(jsonlite); library(DBI); library(RSQLite) })
source("R/03_rules.R")

ASOF <- as.Date("2026-12-05")
WEB  <- "web/public/data"
dir.create(WEB, recursive = TRUE, showWarnings = FALSE)
dir.create("outputs", showWarnings = FALSE)
D <- load_clean()

# ---- 1. current state ------------------------------------------------------------
R <- run_engine(D, ASOF)
st <- R$status; req <- R$req

# ---- 2. weekly history (engine re-run on data available at each date) -----------
snap_dates <- seq(as.Date("2026-08-01"), ASOF, by = "week")
exc_types <- names(EXC)
snaps <- map(snap_dates, function(d) {
  r <- run_engine(D, d)
  mask <- r$exc %>% mutate(bit = 2^(match(type, exc_types) - 1)) %>% distinct(aid, type, bit) %>%
    group_by(aid) %>% summarise(mask = sum(bit), .groups = "drop")
  r$status %>% select(aid, category) %>% left_join(mask, by = "aid") %>%
    mutate(cat = match(category, CATS) - 1, mask = coalesce(mask, 0), date = d) %>% select(aid, date, cat, mask)
})
snap <- bind_rows(snaps)

# when did each currently-open exception first appear (consecutive weeks up to today)?
opened <- snap %>% select(aid, date, mask) %>%
  crossing(type = exc_types) %>% mutate(on = bitwAnd(mask, 2^(match(type, exc_types) - 1)) > 0) %>%
  arrange(aid, type, date) %>% group_by(aid, type) %>%
  summarise(opened = { o <- on; if (!last(o)) as.Date(NA) else { i <- length(o); while (i > 1 && o[i - 1]) i <- i - 1; date[i] } },
            .groups = "drop")
exc <- R$exc %>% left_join(opened, by = c("aid", "type")) %>%
  mutate(opened = coalesce(opened, ASOF), days_open = as.integer(ASOF - opened), type_label = unname(EXC[type]))

# ---- 3. money -----------------------------------------------------------------------
allowed_of <- function(track, period) map2_dbl(track, period, ~ RULES$allowed[[.x]][[.y]])
# Billing needs active care (RFA p.27): after a missed quarterly window or an opt-out, monthly claims stop.
first_miss <- req %>% filter(q_status == "Missed") %>% group_by(aid) %>% summarise(miss_close = min(q_close), .groups = "drop")
fin <- st %>% left_join(select(D$al, aid, pid), by = c("aid", "pid")) %>% left_join(first_miss, by = "aid") %>%
  mutate(allowed = allowed_of(track, period) + ifelse(rural & track %in% c("eCKM", "CKM") & period == "Initial", RULES$rural_addon, 0),
         eligible = is.na(elig_result),
         billable = eligible & baseline_status %in% c("Complete", "Pending")) %>%
  group_by(pid) %>%
  mutate(n_bill = sum(billable), multi_disc = billable & n_bill > 1 & allowed < suppressWarnings(max(allowed[billable]))) %>% ungroup() %>%
  mutate(allowed = ifelse(multi_disc, allowed * (1 - RULES$multitrack_discount), allowed),
         medicare = round(allowed * RULES$medicare_share, 2),
         months = pmin(12, floor(day / 30.4375) + 1),
         pause_date = pmin(miss_close, optout_date, na.rm = TRUE),
         cap = ifelse(is.na(pause_date), 12, pmax(0, floor(as.numeric(pause_date - align_date) / 30.4375))),
         paid_m = pmin(months, 6, cap), sched_m = pmax(0, pmin(6, cap) - paid_m),
         wh_m = pmax(0, pmin(12, cap) - 6), lost_m = 12 - pmin(12, cap),
         paid_to_date = ifelse(billable, round(paid_m / 12 * medicare, 2), 0),
         scheduled    = ifelse(billable, round(sched_m / 12 * medicare, 2), 0),
         withhold     = ifelse(billable, round(wh_m / 12 * medicare, 2), 0),
         lost_paused  = ifelse(billable, round(lost_m / 12 * medicare, 2), 0),
         billing_paused = billable & !is.na(pause_date),
         lost_unaligned = ifelse(eligible & !billable, medicare, 0)) %>%
  select(aid, allowed, medicare, billable, paid_to_date, scheduled, withhold, lost_paused, billing_paused, lost_unaligned, multi_disc)
subst_flag <- D$subst %>% filter(claim_date <= ASOF) %>% distinct(aid) %>% mutate(subst = TRUE)

# ---- 3b. ACCESS compliance checks (each should be 0 or is informational) ----------------
alc <- D$al %>% select(aid, pid, track, period)
bvals <- req %>% filter(!is.na(b)) %>% select(aid, measure, b, b2, track, prediab, diab, dyslip, ascvd)
controlled <- bvals %>% mutate(ctrl = case_when(
    measure == "BP" ~ b < 130, measure == "WT" ~ b2 < 30,
    measure == "A1C" & track == "eCKM" ~ !prediab | b < 6.5, measure == "A1C" ~ !diab | b < 7.5,
    measure == "LDL" & ascvd ~ b < 70, measure == "LDL" ~ !dyslip | b < 100,
    measure %in% c("PHQ9", "GAD7") ~ b < 10, TRUE ~ TRUE)) %>%
  group_by(aid) %>% summarise(all_ctrl = all(ctrl), n = n(), .groups = "drop")
init_ctrl <- alc %>% filter(period == "Initial", track %in% c("eCKM", "CKM", "BH")) %>% inner_join(controlled, by = "aid") %>%
  filter(all_ctrl, n >= 2) %>% semi_join(filter(fin, billable), by = "aid")
# Medicare dollars at stake if CMS re-classifies them to the Follow-On rate
init_ctrl_usd <- sum(map_dbl(init_ctrl$track, ~ (RULES$allowed[[.x]][["Initial"]] - RULES$allowed[[.x]][["Follow-On"]]) * RULES$medicare_share))
both_ckm <- alc %>% group_by(pid) %>% summarise(k = all(c("eCKM", "CKM") %in% track), .groups = "drop") %>% filter(k)
stale_rej <- D$subs %>% filter(submitted_on <= ASOF, reject_code %in% c("R03", "R05"))
compliance <- tibble::tribble(
  ~check, ~source, ~count, ~expect,
  sprintf("Initial Period alignment already at every control target at baseline: CMS defines these as Follow-On ($%s a year at risk)", format(round(init_ctrl_usd), big.mark = ",")), "Targets v10, p.3", nrow(init_ctrl), "Review",
  "Beneficiary in eCKM and CKM at the same time", "RFA p.16", nrow(both_ckm), "0",
  "Baseline not accepted within 60 days (unaligned; re-align via Alignment API)", "Targets v10, p.7", sum(st$baseline_status %in% c("Late (unaligned)", "Overdue (unaligned)") & is.na(st$elig_result)), "Report",
  "Quarterly window missed: billing paused, cannot count toward OAR", "Targets v10, p.7; RFA p.27", sum(st$any_missed %in% TRUE & is.na(st$elig_result)), "Report",
  "Beneficiary opted out: kept in OAR denominator", "Targets v10, p.6", sum(!is.na(st$optout_date)), "Report",
  "Excluded: MA, hospice, PACE, ESRD dialysis or moved", "RFA p.15-16; Targets v10, p.6", sum(!is.na(st$elig_result)), "Report",
  "Submissions rejected for collection date outside the validity window", "Targets v10, p.6", nrow(stale_rej), "Report"
)
print(compliance)

# ---- 4. SQL worklists (SQLite) -> outputs/*.csv -------------------------------------
al_tbl <- st %>% left_join(select(D$al, aid, site_name, coach, panel), by = "aid") %>%
  mutate(across(where(~ inherits(.x, "Date")), as.character))
con <- dbConnect(SQLite(), ":memory:")
dbWriteTable(con, "alignments", al_tbl)
dbWriteTable(con, "exceptions", exc %>% mutate(across(where(~ inherits(.x, "Date")), as.character)))
sql_worklist <- read_file("sql/exception_worklist.sql")
sql_coach    <- read_file("sql/scoreboard_by_coach.sql")
worklist <- dbGetQuery(con, sql_worklist)
coach_sb <- dbGetQuery(con, sql_coach)
dbDisconnect(con)
write_csv(worklist, sprintf("outputs/exception_worklist_%s.csv", ASOF))
write_csv(coach_sb, "outputs/scoreboard_by_coach.csv")
cat("Worklist rows:", nrow(worklist), "\n"); print(coach_sb)

# ---- 5. JSON for the web app ----------------------------------------------------------
dstr <- function(x) ifelse(is.na(x), NA_character_, format(x, "%Y-%m-%d"))
meas <- req %>% transmute(aid, m = measure, q, eop, st = m_status, b = round(b, 1), v = round(v, 1),
                          v2 = round(v2, 1), fu = dstr(fu_date), qs = q_status, qo = dstr(q_open), qc = dstr(q_close),
                          fresh, lv = dstr(last_valid_date),
                          tgt = target_text(measure, track, b, ascvd))
meas_list <- split(select(meas, -aid), meas$aid)

alj <- D$al %>% select(aid, pid, site_id, site_name, state, coach, panel, age, age_group, sex, race_eth, dual, dx_codes, pain_site) %>%
  inner_join(st %>% select(aid, track, period, align_date, day, rural, category, baseline_status, base_due, base_done,
                           base_missing, next_due, days_since_contact, elig_result, elig_date, optout_date, eop_due), by = "aid") %>%
  left_join(fin, by = "aid") %>% left_join(subst_flag, by = "aid") %>%
  mutate(subst = coalesce(subst, FALSE),
         across(c(align_date, base_due, base_done, next_due, elig_date, optout_date, eop_due), dstr),
         age_group = as.character(age_group))
alj$measures <- unname(meas_list[alj$aid])

obs <- D$obs %>% filter(date <= ASOF) %>%
  transmute(pid, m = measure, d = dstr(date), v = round(value, 1), v2 = round(value2, 1), ok = valid, r = reason, s = source)
series <- split(select(obs, -pid), obs$pid)

subs <- D$subs %>% filter(submitted_on <= ASOF) %>%
  transmute(aid, m = measure, t = substr(submission_type, 1, 1), c = dstr(collected_on), s = dstr(submitted_on),
            ok = status == "ACCEPTED", code = reject_code, b = batch_id, v = value)

snap_w <- snap %>% mutate(i = match(date, snap_dates)) %>% arrange(aid, i)
snap_json <- list(dates = dstr(snap_dates),
                  cat = map(split(snap_w, snap_w$aid), function(x) { v <- rep(-1, length(snap_dates)); v[x$i] <- x$cat; v }),
                  mask = map(split(snap_w, snap_w$aid), function(x) { v <- rep(0, length(snap_dates)); v[x$i] <- x$mask; v }))

raw_counts <- tibble(file = list.files("data-raw", full.names = TRUE)) %>%
  mutate(rows = map_int(file, ~ nrow(read_csv(.x, show_col_types = FALSE, col_types = cols(.default = "c")))), file = basename(file))
meta <- list(
  asof = dstr(ASOF), generated = format(Sys.time(), "%Y-%m-%d %H:%M"),
  rules = RULES, cats = CATS, exc_types = as.list(EXC), measure_labels = as.list(MEASURE_LABEL),
  reject_reasons = list(R01 = "BP manual entry not permitted", R02 = "BP must average >= 3 readings",
                        R03 = "Collected > 15 days before submission", R04 = "Patient-reported lab not permitted",
                        R05 = "Lab outside clinical validity window", R06 = "uACR must be quantitative",
                        R07 = "Incomplete instrument", R08 = "FHIR validation error", R09 = "Beneficiary not in alignment roster"),
  dq_log = read_csv(file.path(CLEAN, "dq_log.csv"), show_col_types = FALSE),
  raw_files = raw_counts,
  sql = list(worklist = sql_worklist, coach = sql_coach),
  coach_scoreboard_sql_result = coach_sb,
  compliance = compliance,
  rule_checklist = read_csv("docs/access_rule_checklist.csv", show_col_types = FALSE),
  sites = read_csv("data-raw/site_master.csv", show_col_types = FALSE) %>%
    left_join(read_csv("data-raw/site_enrollment_funnel.csv", show_col_types = FALSE), by = "site_id"),
  assumptions = read_csv("data-raw/simulation_assumptions.csv", show_col_types = FALSE)
)

# ---- data files offered for download / viewing in the app (copied to web/public/files) ----
FILE_DESC <- c(
  ehr_registry_export.csv = "EHR registry export: one row per alignment, messy IDs, dates, site and track labels",
  device_bp_readings.csv = "Cellular BP cuff feed: one row per reading, including manual entries and typos",
  weights.csv = "Scale and self-reported weights in mixed units",
  labs_hie_results.csv = "Lab results from reference labs, HIE and point of care",
  prom_responses.csv = "Questionnaires at item level: PHQ-9, GAD-7, PROMIS, NRS",
  cms_submission_log.csv = "CMS Data Reporting API log: every measure submission, accepted or rejected",
  cms_eligibility_checks.csv = "CMS Eligibility API events: MA, hospice, PACE, ESRD, moved, opt-out",
  bcda_substitute_claims.csv = "BCDA claims for substitute services billed by other providers",
  site_master.csv = "Center master: state, county, MAC, HIE",
  site_enrollment_funnel.csv = "Enrollment funnel per center",
  simulation_assumptions.csv = "Every simulation input and its basis",
  alignments.csv = "Clean alignments with condition flags from ICD-10",
  bp_occasions.csv = "BP readings averaged into occasions, with CMS validity",
  labs.csv = "Clean labs in standard units, with CMS validity",
  proms.csv = "Scored questionnaires, with completeness",
  submissions.csv = "Typed CMS submission log",
  eligibility.csv = "Typed eligibility events",
  substitute_claims.csv = "Typed substitute claims",
  dq_log.csv = "Every cleaning rule and how many rows it touched",
  scoreboard_by_coach.csv = "SQL output: scoreboard by coach")
FDIR <- "web/public/files"
unlink(FDIR, recursive = TRUE); dir.create(FDIR, recursive = TRUE)
file.copy(c("data-raw", "data/clean", "outputs"), FDIR, recursive = TRUE)
files_meta <- bind_rows(
  tibble(layer = "Raw extract", path = file.path("data-raw", list.files("data-raw", pattern = "csv$"))),
  tibble(layer = "Clean table", path = file.path("clean", list.files("data/clean", pattern = "csv$"))),
  tibble(layer = "Output", path = file.path("outputs", list.files("outputs", pattern = "csv$")))) %>%
  mutate(file = basename(path), size_kb = round(file.size(file.path(FDIR, path)) / 1024),
         rows = map_int(file.path(FDIR, path), ~ length(readLines(.x, warn = FALSE)) - 1L),
         desc = coalesce(unname(FILE_DESC[file]), ifelse(grepl("^exception_worklist", file), "SQL output: exception worklist", "")))
meta$files <- files_meta

wj <- function(x, f) write_json(x, file.path(WEB, f), auto_unbox = TRUE, na = "null", null = "null", digits = NA, dataframe = "rows")
wj(alj, "alignments.json")
wj(exc %>% mutate(across(c(due_date, opened), dstr)), "exceptions.json")
wj(series, "series.json")
wj(subs, "submissions.json")
wj(snap_json, "snapshots.json")
wj(meta, "meta.json")
for (f in list.files(WEB, full.names = TRUE)) cat(sprintf("%-22s %7.0f KB\n", basename(f), file.size(f) / 1024))
