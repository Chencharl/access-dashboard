# =============================================================================
# 02_clean.R — raw extracts  ->  standardized intermediate tables (data/clean)
#
# Every rule that drops, fixes or flags records is written to dq_log.csv so the
# dashboard (and an auditor) can see exactly what happened between source
# systems and the numbers we report.
# =============================================================================
suppressPackageStartupMessages({
  library(dplyr); library(tidyr); library(readr); library(stringr); library(lubridate); library(purrr)
})
RAW <- "data-raw"; OUT <- "data/clean"
dir.create(OUT, recursive = TRUE, showWarnings = FALSE)
TODAY <- as.Date("2026-12-05")

dq <- list()
log_dq <- function(source, step, rule, n_in, n_affected, action) {
  dq[[length(dq) + 1]] <<- tibble(source = source, step = step, rule = rule,
                                   n_in = n_in, n_affected = n_affected, action = action)
}

# ---- helpers ------------------------------------------------------------------
std_id <- function(x) {
  x <- toupper(gsub("[^0-9A-Za-z]", "", x))
  ifelse(grepl("^[0-9]+$", x), paste0("P", x), x)
}
std_date <- function(x) as.Date(parse_date_time(x, orders = c("Ymd", "mdY", "dbY"), quiet = TRUE))
key <- function(x) toupper(gsub("[^A-Za-z]", "", x))

sites <- read_csv(file.path(RAW, "site_master.csv"), show_col_types = FALSE) %>% mutate(k = key(site_name))
track_map <- c(ECKM = "eCKM", EARLYCKM = "eCKM", CKM = "CKM", CARDIOKIDNEYMETABOLIC = "CKM",
               BH = "BH", BEHAVIORALHEALTH = "BH", MSK = "MSK", MUSCULOSKELETAL = "MSK")

# ---- 1. registry ------------------------------------------------------------------
reg_raw <- read_csv(file.path(RAW, "ehr_registry_export.csv"), col_types = cols(.default = "c"))
n0 <- nrow(reg_raw)
reg <- reg_raw %>% mutate(pid = std_id(patient_id))
log_dq("EHR registry", "Standardize", "Patient ID normalized to P#####", n0,
       sum(reg$pid != reg$patient_id), "Fixed")
reg <- reg %>% mutate(align_date = std_date(alignment_date), dob_d = std_date(dob))
log_dq("EHR registry", "Standardize", "Dates parsed from 3 formats (ISO, US, dd-Mon-yyyy)", n0,
       sum(!grepl("^\\d{4}-\\d{2}-\\d{2}$", reg$alignment_date)), "Fixed")
reg <- reg %>% mutate(k = key(site)) %>% left_join(select(sites, k, site_id, site_name, state), by = "k")
log_dq("EHR registry", "Standardize", "Site name mapped to site master", n0,
       sum(reg$site != reg$site_name, na.rm = TRUE), "Fixed")
reg <- reg %>% mutate(track_std = unname(track_map[key(track)]))
log_dq("EHR registry", "Standardize", "Track label mapped (eCKM / CKM / BH / MSK)", n0,
       sum(reg$track != reg$track_std), "Fixed")
reg <- reg %>% mutate(sex = substr(toupper(sex), 1, 1))
dup_n <- sum(duplicated(reg$alignment_id))
reg <- reg %>% distinct(alignment_id, .keep_all = TRUE)
log_dq("EHR registry", "De-duplicate", "Duplicate alignment rows removed", n0, dup_n, "Removed")
n1 <- nrow(reg)
reg <- reg %>% mutate(track_std = coalesce(track_std, track)) %>% arrange(pid, track_std, align_date)
xsite_n <- sum(duplicated(reg[, c("pid", "track_std")]))
reg <- reg %>% distinct(pid, track_std, .keep_all = TRUE)
log_dq("EHR registry", "De-duplicate", "Same beneficiary registered at two centers (kept first center)", n1, xsite_n, "Merged")

has <- function(codes, pat) grepl(pat, codes)
alignments <- reg %>% transmute(
  aid = alignment_id, pid, track = track_std, period = period_type, align_date,
  dob = dob_d, age = floor(as.numeric(TODAY - dob_d) / 365.25), sex,
  race_eth = race_ethnicity, dual = dual_eligible == "Y", rural = rural == "Y",
  height_in = as.numeric(height_in), site_id, site_name, state,
  coach = care_coach, panel = clinician_panel, dx_codes,
  htn = has(dx_codes, "I10"), dyslip = has(dx_codes, "E78\\.5"), prediab = has(dx_codes, "R73\\.03"),
  obese = has(dx_codes, "E66"), diab = has(dx_codes, "E11"),
  ckd = case_when(has(dx_codes, "N18\\.31") ~ "3a", has(dx_codes, "N18\\.32") ~ "3b", TRUE ~ NA_character_),
  ascvd = has(dx_codes, "I25"), dep = has(dx_codes, "F3[23]"), anx = has(dx_codes, "F41"),
  pain_site = case_when(has(dx_codes, "M54\\.5") ~ "Low back", has(dx_codes, "M25\\.56") ~ "Knee",
                        has(dx_codes, "M54\\.2") ~ "Neck", has(dx_codes, "M25\\.51") ~ "Shoulder",
                        has(dx_codes, "M25\\.55") ~ "Hip", TRUE ~ NA_character_)
) %>% mutate(age_group = cut(age, c(0, 64, 74, 84, 200), labels = c("<65", "65-74", "75-84", "85+")))
# patient-level conditions are the union across a patient's alignments
alignments <- alignments %>% group_by(pid) %>%
  mutate(across(c(htn, dyslip, prediab, obese, diab, ascvd, dep, anx), any)) %>% ungroup()
write_csv(alignments, file.path(OUT, "alignments.csv"))

# ---- 2. BP device readings -> measurement occasions -------------------------------
bp_raw <- read_csv(file.path(RAW, "device_bp_readings.csv"), col_types = cols(.default = "c")) %>%
  mutate(pid = std_id(patient_id), ts = ymd_hms(measured_at), sbp = as.numeric(systolic), dbp = as.numeric(diastolic))
n0 <- nrow(bp_raw)
bp <- bp_raw %>% mutate(
  bad_range = !(between(sbp, 70, 250) & between(dbp, 40, 150)),
  bad_order = !bad_range & dbp >= sbp)
log_dq("Device BP", "Plausibility", "Systolic 70-250 and diastolic 40-150 mmHg", n0, sum(bp$bad_range), "Reading excluded")
log_dq("Device BP", "Plausibility", "Diastolic must be lower than systolic", n0, sum(bp$bad_order), "Reading excluded")
bp_occ <- bp %>% filter(!bad_range, !bad_order) %>%
  group_by(pid, date = as.Date(ts), source) %>%
  summarise(n_readings = n(), sbp = round(mean(sbp), 1), dbp = round(mean(dbp), 1), .groups = "drop") %>%
  mutate(reason = case_when(source == "manual_entry" ~ "R01", n_readings < 3 ~ "R02", TRUE ~ NA_character_),
         valid = is.na(reason))
log_dq("Device BP", "Aggregate", "Readings averaged into same-day measurement occasions", n0, nrow(bp_occ), "Aggregated")
log_dq("Device BP", "CMS validity", "Manual entry not permitted (device transmission required)", nrow(bp_occ),
       sum(bp_occ$reason %in% "R01"), "Flagged invalid")
log_dq("Device BP", "CMS validity", "Occasion must average >= 3 readings", nrow(bp_occ),
       sum(bp_occ$reason %in% "R02"), "Flagged invalid")
write_csv(bp_occ, file.path(OUT, "bp_occasions.csv"))

# ---- 3. weights ------------------------------------------------------------------------
ht <- alignments %>% distinct(pid, height_in)
wt_raw <- read_csv(file.path(RAW, "weights.csv"), col_types = cols(.default = "c"))
n0 <- nrow(wt_raw)
wt <- wt_raw %>% mutate(pid = std_id(patient_id), date = std_date(measured_on), w = as.numeric(weight),
                        is_kg = tolower(unit) == "kg", wt_lb = round(ifelse(is_kg, w * 2.20462, w), 1))
log_dq("Weights", "Standardize", "kg converted to lb", n0, sum(wt$is_kg), "Fixed")
log_dq("Weights", "Standardize", "Unit spelling harmonized (lb / lbs / LB)", n0, sum(!wt$is_kg & wt$unit != "lb"), "Fixed")
bad <- !between(wt$wt_lb, 70, 700)
log_dq("Weights", "Plausibility", "Weight 70-700 lb", n0, sum(bad), "Excluded")
wt <- wt %>% filter(!bad) %>% left_join(ht, by = "pid") %>%
  mutate(bmi = round(703 * wt_lb / height_in^2, 1)) %>%
  distinct(pid, date, .keep_all = TRUE) %>%
  transmute(pid, date, wt_lb, bmi, source, valid = TRUE, reason = NA_character_)
write_csv(wt, file.path(OUT, "weights.csv"))

# ---- 4. labs --------------------------------------------------------------------------
lab_raw <- read_csv(file.path(RAW, "labs_hie_results.csv"), col_types = cols(.default = "c"))
n0 <- nrow(lab_raw)
lab <- lab_raw %>% mutate(
  pid = std_id(patient_id), date = std_date(collected_on), value = as.numeric(value),
  measure = case_when(loinc == "4548-4" ~ "A1C", loinc == "13457-7" ~ "LDL", loinc == "98979-8" ~ "EGFR", loinc == "9318-7" ~ "UACR"))
log_dq("Labs / HIE", "Standardize", "Test names mapped by LOINC (e.g. 'HGBA1C' -> 4548-4)", n0,
       sum(!lab$test_name %in% c("HbA1c", "LDL-C (calc)", "eGFR (CKD-EPI 2021)", "uACR")), "Fixed")
mm <- lab$unit %in% "mmol/L"
lab <- lab %>% mutate(value = ifelse(mm, round(value * 38.67), value))
log_dq("Labs / HIE", "Standardize", "LDL mmol/L converted to mg/dL (x 38.67)", n0, sum(mm), "Fixed")
lab <- lab %>% mutate(reason = case_when(source == "Patient-reported" ~ "R04",
                                         measure == "UACR" & method %in% c("dipstick", "uPCR") ~ "R06",
                                         TRUE ~ NA_character_), valid = is.na(reason))
log_dq("Labs / HIE", "CMS validity", "Patient-reported lab values not permitted", n0, sum(lab$reason %in% "R04"), "Flagged invalid")
log_dq("Labs / HIE", "CMS validity", "uACR must be quantitative (no dipstick / uPCR)", n0, sum(lab$reason %in% "R06"), "Flagged invalid")
lab <- lab %>% select(pid, measure, date, value, unit, source, method, valid, reason)
write_csv(lab, file.path(OUT, "labs.csv"))

# ---- 5. PROMs -------------------------------------------------------------------------
pr_raw <- read_csv(file.path(RAW, "prom_responses.csv"), col_types = cols(.default = "c"))
n0 <- nrow(pr_raw)
pr <- pr_raw %>% mutate(
  pid = std_id(patient_id), date = std_date(administered_on),
  measure = case_when(grepl("PHQ", instrument) ~ "PHQ9", grepl("GAD", instrument) ~ "GAD7",
                      grepl("Pain Interference", instrument) ~ "PI", grepl("Physical Function", instrument) ~ "PF",
                      grepl("NRS", instrument) ~ "NRS"))
items <- pr %>% select(starts_with("item_")) %>% mutate(across(everything(), as.numeric)) %>% as.matrix()
k_needed <- ifelse(pr$measure == "PHQ9", 9, ifelse(pr$measure == "GAD7", 7, 0))
answered <- rowSums(!is.na(items))
pr <- pr %>% mutate(
  complete = k_needed == 0 | answered >= k_needed,
  value = case_when(measure %in% c("PHQ9", "GAD7") & complete ~ rowSums(items, na.rm = TRUE),
                    measure %in% c("PI", "PF") ~ as.numeric(t_score), measure == "NRS" ~ as.numeric(score)),
  reason = ifelse(complete, NA_character_, "R07"), valid = complete)
log_dq("PROMs", "Score", "PHQ-9 / GAD-7 totals computed from item responses", n0, sum(k_needed > 0), "Derived")
log_dq("PROMs", "CMS validity", "Instrument incomplete (unanswered items) - not scorable", n0, sum(!pr$complete), "Flagged invalid")
pr <- pr %>% select(pid, measure, date, value, mode, valid, reason)
write_csv(pr, file.path(OUT, "proms.csv"))

# ---- 6. submissions, eligibility, substitute-service claims ----------------------------
subs <- read_csv(file.path(RAW, "cms_submission_log.csv"), col_types = cols(.default = "c")) %>%
  mutate(collected_on = as.Date(collected_on), submitted_on = as.Date(submitted_on), value = as.numeric(value))
write_csv(subs, file.path(OUT, "submissions.csv"))
elig <- read_csv(file.path(RAW, "cms_eligibility_checks.csv"), col_types = cols(.default = "c")) %>%
  mutate(pid = std_id(patient_id), check_date = as.Date(check_date)) %>% select(pid, check_date, result)
write_csv(elig, file.path(OUT, "eligibility.csv"))
subst <- read_csv(file.path(RAW, "bcda_substitute_claims.csv"), col_types = cols(.default = "c")) %>%
  mutate(claim_date = as.Date(claim_date)) %>% rename(aid = alignment_id, pid = patient_id)
write_csv(subst, file.path(OUT, "substitute_claims.csv"))

dq_log <- bind_rows(dq)
write_csv(dq_log, file.path(OUT, "dq_log.csv"))
print(dq_log, n = 50, width = 160)
cat("\nClean tables:", paste(list.files(OUT), collapse = ", "), "\n")
