# =============================================================================
# 03_rules.R — ACCESS Model rules engine
#
# run_engine(asof) evaluates every alignment exactly as of a given date, using
# only data that existed on that date. Running it week by week gives a true
# history (no back-filled numbers).
#
# Rule sources (CMS, Effective Period 2026-07-05 to 2027-12-31):
#   * Model Payment Amounts & Performance Targets (OAP amounts, measure targets,
#     validity windows, reporting windows, OAR definition)
#   * Request for Applications pp. 27-30 (monthly payments months 1-6, 50% withhold,
#     semi-annual reconciliation, Clinical Outcome / Substitute Spend Adjustments)
#   * RFA Appendix C (BP device + >= 3 readings, lab source rules, quantitative uACR)
# =============================================================================
suppressPackageStartupMessages({ library(dplyr); library(tidyr); library(readr); library(purrr) })

CLEAN <- "data/clean"
RULES <- list(
  baseline_days = 60, q_open = 70, q_close = 110, eop_days = 425,
  validity_device_prom = 15, oat = 0.50, sst = 0.90, coa_cap = 0.50, ssa_cap = 0.25,
  medicare_share = 0.80, multitrack_discount = 0.05, rural_addon = 15,
  allowed = list(eCKM = c(Initial = 360, `Follow-On` = 180), CKM = c(Initial = 420, `Follow-On` = 210),
                 MSK = c(Initial = 180, `Follow-On` = 0), BH = c(Initial = 180, `Follow-On` = 90))
)
LABS <- c("A1C", "LDL", "EGFR", "UACR")
MEASURE_LABEL <- c(BP = "Blood pressure", WT = "Weight / BMI", A1C = "HbA1c", LDL = "LDL-C", EGFR = "eGFR",
                   UACR = "uACR", PHQ9 = "PHQ-9", GAD7 = "GAD-7", PGIC = "PGIC (global impression of change)", PI = "PROMIS Pain Interference",
                   PF = "PROMIS Physical Function", NRS = "Pain intensity (NRS)")

# ---- load clean data -----------------------------------------------------------
load_clean <- function() {
  al <- read_csv(file.path(CLEAN, "alignments.csv"), show_col_types = FALSE)
  bp <- read_csv(file.path(CLEAN, "bp_occasions.csv"), show_col_types = FALSE) %>%
    transmute(pid, measure = "BP", date, value = sbp, value2 = dbp, n_readings, source, valid, reason)
  wt <- read_csv(file.path(CLEAN, "weights.csv"), show_col_types = FALSE) %>%
    transmute(pid, measure = "WT", date, value = wt_lb, value2 = bmi, source, valid, reason)
  lb <- read_csv(file.path(CLEAN, "labs.csv"), show_col_types = FALSE) %>%
    transmute(pid, measure, date, value, source, valid, reason)
  pr <- read_csv(file.path(CLEAN, "proms.csv"), show_col_types = FALSE) %>%
    transmute(pid, measure, date, value, source = mode, valid, reason)
  obs <- bind_rows(bp, wt, lb, pr) %>% mutate(reason = as.character(reason))
  subs <- read_csv(file.path(CLEAN, "submissions.csv"), show_col_types = FALSE,
                   col_types = cols(reject_code = "c", reject_reason = "c")) %>% rename(aid = alignment_id, pid = patient_id)
  elig <- read_csv(file.path(CLEAN, "eligibility.csv"), show_col_types = FALSE)
  subst <- read_csv(file.path(CLEAN, "substitute_claims.csv"), show_col_types = FALSE)
  list(al = al, obs = obs, subs = subs, elig = elig, subst = subst)
}

# ---- which measures each alignment must report -----------------------------------
required_measures <- function(al) {
  al %>% select(aid, track, diab, ckd, prediab, dyslip, ascvd) %>%
    mutate(m = pmap(list(track, diab, ckd, prediab, dyslip, ascvd), function(track, diab, ckd, prediab, dyslip, ascvd) {
      kidney <- diab | !is.na(ckd)
      # base = required at baseline; q = quarterly; eop = target evaluated at end of period
      # (CMS Payment Amounts and Performance Targets v10, Tables 3-6)
      switch(track,
        eCKM = tibble(measure = c("BP", "WT", "A1C", "LDL"), base = T, q = c(T, T, F, F), eop = c(T, T, prediab, dyslip)),
        CKM  = tibble(measure = c("BP", "WT", "A1C", "LDL", if (kidney) c("EGFR", "UACR")), base = T,
                      q = c(T, T, F, F, if (kidney) c(F, F)), eop = c(T, T, diab, dyslip | ascvd, if (kidney) c(F, F))),
        BH   = tibble(measure = c("PHQ9", "GAD7", "PGIC"), base = c(T, T, F), q = c(T, T, F), eop = T),
        MSK  = tibble(measure = c("PI", "PF", "NRS", "PGIC"), base = c(T, T, T, F), q = c(T, T, T, F), eop = T))
    })) %>% select(aid, m) %>% unnest(m)
}

lab_validity <- function(measure, prediab, diab, dyslip, ascvd) {
  case_when(measure == "A1C" & (prediab | diab) ~ 365, measure == "A1C" ~ 730,
            measure == "LDL" & dyslip ~ 365, measure == "LDL" ~ 730,          # 1 year for dyslipidemia only
            measure %in% c("EGFR", "UACR") ~ 365, TRUE ~ 15)
}

# target met? (vectorised).  b = baseline value, v = latest value, v2 = latest BMI
target_met <- function(measure, track, b, v, v2, prediab, diab, dyslip, ascvd) {
  case_when(
    measure == "BP"   ~ v < 130 | v <= b - 15,
    measure == "WT"   ~ (v2 < 30 & v <= b * 1.05) | v <= b * 0.95,
    measure == "A1C" & track == "eCKM" ~ v < 6.5,
    measure == "A1C" & track == "CKM"  ~ v < 7.5 | v <= b - 1.0,
    measure == "LDL" & ascvd ~ v < 70 | v <= b - 30,
    measure == "LDL"  ~ v < 100 | v <= b - 30,
    measure == "PHQ9" ~ ifelse(b >= 10, v <= b - 5, v < 10),
    measure == "GAD7" ~ ifelse(b >= 10, v <= b - 4, v < 10),
    measure == "PI"   ~ v <= b - 2,
    measure == "PF"   ~ v >= b + 2,
    measure == "NRS"  ~ v <= b + 2,
    TRUE ~ NA)
}
target_text <- function(measure, track, b, ascvd) {
  f <- function(x, d = 0) formatC(x, format = "f", digits = d)
  case_when(
    measure == "BP"   ~ paste0("SBP < 130 or <= ", f(b - 15), " (baseline - 15)"),
    measure == "WT"   ~ paste0("BMI < 30 & <= +5% (", f(b * 1.05), " lb), or <= ", f(b * 0.95), " lb (-5%)"),
    measure == "A1C" & track == "eCKM" ~ "HbA1c < 6.5%",
    measure == "A1C"  ~ paste0("HbA1c < 7.5% or <= ", f(b - 1, 1), "% (-1.0)"),
    measure == "LDL" & ascvd ~ paste0("LDL < 70 or <= ", f(b - 30), " mg/dL (-30)"),
    measure == "LDL"  ~ paste0("LDL < 100 or <= ", f(b - 30), " mg/dL (-30)"),
    measure == "PHQ9" ~ ifelse(b >= 10, paste0("PHQ-9 <= ", f(b - 5), " (-5 points)"), "PHQ-9 < 10"),
    measure == "GAD7" ~ ifelse(b >= 10, paste0("GAD-7 <= ", f(b - 4), " (-4 points)"), "GAD-7 < 10"),
    measure == "PI"   ~ paste0("T-score <= ", f(b - 2, 1), " (-2)"),
    measure == "PF"   ~ paste0("T-score >= ", f(b + 2, 1), " (+2)"),
    measure == "NRS"  ~ paste0("NRS <= ", f(b + 2), " (no more than +2)"),
    measure %in% c("EGFR", "UACR") ~ "Baseline submitted = success",
    measure == "PGIC" ~ "Submit at end of period = success",
    TRUE ~ "Baseline submitted = success")
}

CATS <- c("On track", "Off track", "Data gap", "Missed window", "Lost to follow-up or opted out",
          "Early (under 70 days)", "Baseline pending", "Unaligned (baseline missed)", "Excluded (eligibility)")
EXC <- c(BASE_PENDING = "First measurements due", BASE_OVERDUE = "First measurements late", Q_OPEN = "Quarterly check-in open",
         Q_MISSED = "Quarterly check-in missed", STALE = "Needs a fresh reading", INVALID = "Reading not valid",
         DRIFT = "Not at goal yet", LTFU = "Stopped measuring", ELIG = "No longer eligible")

# =============================================================================
run_engine <- function(D, asof, detail = TRUE) {
  al <- D$al %>% filter(align_date <= asof) %>%
    mutate(day = as.integer(asof - align_date))
  obs <- D$obs %>% filter(date <= asof)
  subs <- D$subs %>% filter(submitted_on <= asof, aid %in% al$aid)
  req <- required_measures(al) %>% left_join(select(al, aid, pid, track, align_date, day, prediab, diab, dyslip, ascvd), by = "aid")

  # ---- eligibility ----
  # Excluded from OAR numerator and denominator: became ineligible or moved. Opt-outs stay in the denominator.
  EXCLUDE <- c("MEDICARE_ADVANTAGE_ENROLLED", "HOSPICE_ELECTION", "PACE_ENROLLED", "ESRD_DIALYSIS", "MOVED_OUT_OF_SERVICE_AREA")
  el_all <- D$elig %>% filter(check_date <= asof)
  el <- el_all %>% filter(result %in% EXCLUDE) %>% group_by(pid) %>% slice_max(check_date, n = 1, with_ties = FALSE) %>% ungroup()
  oo <- el_all %>% filter(result == "BENEFICIARY_UNALIGNED") %>% group_by(pid) %>% summarise(optout_date = min(check_date), .groups = "drop")

  # ---- baseline ----
  acc <- subs %>% filter(status == "ACCEPTED")
  base_acc <- acc %>% filter(submission_type == "baseline") %>% group_by(aid, measure) %>%
    slice_min(submitted_on, n = 1, with_ties = FALSE) %>% ungroup() %>%
    select(aid, measure, base_sub = submitted_on, base_coll = collected_on)
  req <- req %>% left_join(base_acc, by = c("aid", "measure"))
  base <- req %>% filter(base) %>% group_by(aid) %>%
    summarise(n_base_req = n(), n_base_ok = sum(!is.na(base_sub)),
              base_done = if (all(!is.na(base_sub))) max(base_sub) else as.Date(NA),
              base_missing = paste(measure[is.na(base_sub)], collapse = ", "), .groups = "drop")

  # baseline values (from the observation that was submitted)
  bval <- req %>% filter(!is.na(base_coll)) %>%
    left_join(obs %>% filter(valid) %>% select(pid, measure, date, value, value2) %>%
                distinct(pid, measure, date, .keep_all = TRUE),
              by = c("pid", "measure", "base_coll" = "date")) %>%
    select(aid, measure, b = value, b2 = value2)
  req <- req %>% left_join(bval, by = c("aid", "measure"))

  # ---- quarterly windows (per measure, from the last accepted submission) ----
  lastacc <- acc %>% group_by(aid, measure) %>% summarise(L = max(submitted_on), n_acc = n(), .groups = "drop")
  req <- req %>% left_join(lastacc, by = c("aid", "measure")) %>%
    mutate(q_open = L + RULES$q_open, q_close = L + RULES$q_close,
           q_status = case_when(!q | is.na(base_sub) ~ NA_character_,
                                asof < q_open ~ "Upcoming", asof <= q_close ~ "Open", TRUE ~ "Missed"))

  # ---- latest observations ----
  ob_al <- req %>% select(aid, pid, measure, base_coll) %>%
    inner_join(obs, by = c("pid", "measure"), relationship = "many-to-many")
  latest_valid <- ob_al %>% filter(valid, is.na(base_coll) | date > base_coll) %>%
    group_by(aid, measure) %>% slice_max(date, n = 1, with_ties = FALSE) %>% ungroup() %>%
    select(aid, measure, fu_date = date, v = value, v2 = value2)
  latest_any <- ob_al %>% group_by(aid, measure) %>% slice_max(date, n = 1, with_ties = FALSE) %>% ungroup() %>%
    select(aid, measure, last_date = date, last_valid = valid, last_reason = reason)
  last_valid_any <- ob_al %>% filter(valid) %>% group_by(aid, measure) %>%
    summarise(last_valid_date = max(date), .groups = "drop")
  req <- req %>% left_join(latest_valid, by = c("aid", "measure")) %>%
    left_join(latest_any, by = c("aid", "measure")) %>% left_join(last_valid_any, by = c("aid", "measure")) %>%
    mutate(is_lab = measure %in% LABS,
           met = target_met(measure, track, b, v, v2, prediab, diab, dyslip, ascvd),
           m_status = case_when(
             measure == "PGIC" ~ "Due at end of period",
             is.na(base_sub) ~ "No baseline",
             !eop ~ "Baseline only (success)",
             is.na(v) ~ "Awaiting follow-up",
             met ~ "Met", TRUE ~ "Not met"),
           fresh = !is.na(last_valid_date) & as.integer(asof - last_valid_date) <= ifelse(is_lab, 365, RULES$validity_device_prom))

  # ---- alignment-level status ----
  agg <- req %>% group_by(aid) %>% summarise(
    any_missed = any(q_status %in% "Missed"),
    any_open = any(q_status %in% "Open"),
    next_q_close = suppressWarnings(min(q_close[q_status %in% c("Open", "Upcoming")])),
    next_q_open = suppressWarnings(min(q_open[q_status %in% "Upcoming"])),
    n_eop = sum(eop & !is_lab), n_met = sum(m_status == "Met" & !is_lab),
    any_notmet = any(m_status == "Not met"),
    any_await = any(m_status == "Awaiting follow-up" & !is_lab),
    any_gap = any(eop & !is_lab & (m_status == "Awaiting follow-up" | (!is.na(fu_date) & as.integer(asof - fu_date) > 30) |
                                   last_valid %in% FALSE)),
    last_fu = suppressWarnings(max(fu_date, na.rm = TRUE)),
    last_contact = suppressWarnings(max(last_date, na.rm = TRUE)),
    .groups = "drop") %>%
    mutate(across(c(next_q_close, next_q_open, last_fu, last_contact), ~ ifelse(is.infinite(.x), NA, .x)),
           across(c(next_q_close, next_q_open, last_fu, last_contact), ~ as.Date(.x, origin = "1970-01-01")))

  st <- al %>% select(aid, pid, track, period, align_date, day, rural) %>%
    left_join(base, by = "aid") %>% left_join(agg, by = "aid") %>%
    left_join(el %>% select(pid, elig_result = result, elig_date = check_date), by = "pid") %>%
    left_join(oo, by = "pid") %>%
    mutate(
      base_due = align_date + RULES$baseline_days,
      eop_due = align_date + RULES$eop_days,
      baseline_status = case_when(!is.na(base_done) & base_done <= base_due ~ "Complete",
                                  !is.na(base_done) ~ "Late (unaligned)",
                                  asof > base_due ~ "Overdue (unaligned)", TRUE ~ "Pending"),
      days_since_contact = as.integer(asof - last_contact),
      category = case_when(
        !is.na(elig_result) ~ CATS[9],
        baseline_status %in% c("Late (unaligned)", "Overdue (unaligned)") ~ CATS[8],
        baseline_status == "Pending" ~ CATS[7],
        day < 70 ~ CATS[6],                                   # not yet assessable
        any_missed ~ CATS[4],
        !is.na(optout_date) ~ CATS[5],                        # opted out: counts as not met
        is.na(days_since_contact) | days_since_contact > 45 ~ CATS[5],
        any_gap ~ CATS[3],
        any_notmet ~ CATS[2],
        TRUE ~ CATS[1]),
      next_due = pmin(if_else(baseline_status == "Pending", base_due, as.Date(NA)), next_q_close, na.rm = TRUE)
    )

  # ---- exceptions ----
  ex <- list()
  add <- function(df, type, sev, measure, detail, due) {
    if (nrow(df)) ex[[length(ex) + 1]] <<- tibble(aid = df$aid, type = type, severity = sev,
                                                  measure = measure, detail = detail, due_date = due)
  }
  x <- filter(st, baseline_status == "Pending")
  add(x, "BASE_PENDING", ifelse(as.integer(x$base_due - asof) <= 14, "High", "Medium"), x$base_missing,
      paste0("First measurements still missing: ", x$base_missing), x$base_due)
  x <- filter(st, baseline_status == "Overdue (unaligned)", is.na(elig_result))
  add(x, "BASE_OVERDUE", "Critical", x$base_missing,
      paste0("First measurements not sent within 60 days: patient dropped for the year. Re-enroll through the CMS Alignment API. Missing: ", x$base_missing), x$base_due)
  qm <- req %>% filter(q_status %in% c("Open", "Missed")) %>% semi_join(filter(st, is.na(elig_result)), by = "aid")
  x <- qm %>% filter(q_status == "Open") %>% group_by(aid) %>%
    summarise(measure = paste(measure, collapse = ", "), due = suppressWarnings(min(q_close)), .groups = "drop")
  add(x, "Q_OPEN", ifelse(as.integer(x$due - asof) <= 14, "High", "Medium"), x$measure,
      paste0("Quarterly check-in open for ", x$measure), x$due)
  x <- qm %>% filter(q_status == "Missed") %>% group_by(aid) %>%
    summarise(measure = paste(measure, collapse = ", "), due = suppressWarnings(min(q_close)), .groups = "drop")
  add(x, "Q_MISSED", "Critical", x$measure,
      paste0("Quarterly check-in missed (", x$measure, "): patient cannot count this year"), x$due)
  x <- req %>% filter(q, q_status %in% c("Open", "Upcoming"), !is_lab,
                      q_status == "Open" | as.integer(q_open - asof) <= 14,
                      is.na(last_valid_date) | as.integer(asof - last_valid_date) > RULES$validity_device_prom) %>%
    semi_join(filter(st, is.na(elig_result)), by = "aid") %>%
    group_by(aid) %>% summarise(measure = paste(measure, collapse = ", "), due = suppressWarnings(min(q_close)), .groups = "drop")
  add(x, "STALE", "High", x$measure,
      paste0("No valid reading in the last 15 days for ", x$measure, ": book one before sending"), x$due)
  x <- req %>% filter(!is.na(last_valid), !last_valid, as.integer(asof - last_date) <= 30) %>%
    semi_join(filter(st, is.na(elig_result)), by = "aid") %>%
    group_by(aid) %>% summarise(measure = paste(measure, collapse = ", "),
                                why = paste(unique(last_reason), collapse = ","), .groups = "drop")
  add(x, "INVALID", "Medium", x$measure, paste0("Latest ", x$measure, " not valid for CMS (", x$why, "): measure again"), asof + 14)
  x <- req %>% filter(m_status == "Not met", day >= 70) %>% semi_join(filter(st, category == "Off track"), by = "aid") %>%
    group_by(aid) %>% summarise(measure = paste(measure, collapse = ", "), .groups = "drop")
  add(x, "DRIFT", "Medium", x$measure, paste0("Not at goal yet: ", x$measure, ". Clinical review"), as.Date(NA))
  x <- filter(st, category == CATS[5])
  add(x, "LTFU", "High", NA_character_,
      ifelse(is.na(x$optout_date), paste0("No measurement for ", x$days_since_contact, " days: call the patient"),
             paste0("Patient opted out on ", x$optout_date, ": still counts as a miss")), as.Date(NA))
  x <- filter(st, !is.na(elig_result))
  add(x, "ELIG", "High", NA_character_, paste0("No longer eligible (", tolower(gsub("_", " ", x$elig_result)), ") on ", x$elig_date, ": remove from the program"), x$elig_date)
  exc <- bind_rows(ex) %>% mutate(days_left = as.integer(due_date - asof))

  list(status = st, req = req, exc = exc)
}
