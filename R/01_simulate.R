# =============================================================================
# 01_simulate.R — generate SYNTHETIC, deliberately messy ACCESS source extracts
#
# Everything here is fictional. The goal is to mimic what an urgent-care /
# chronic-care organization would actually pull together for the CMS ACCESS
# Model: an EHR registry export, connected-device blood-pressure readings,
# scale weights, lab results from reference labs / HIE, PROM questionnaires,
# the CMS submission log, and claims (BCDA) showing substitute services.
#
# Messiness injected on purpose (and fixed in 02_clean.R):
#   * patient IDs in several formats, duplicate registry rows
#   * three different date formats, inconsistent site / track spellings
#   * weights in lb and kg, LDL partly in mmol/L
#   * manual-entry BP, BP occasions with < 3 readings, typo / swapped readings
#   * patient-reported labs, stale labs, dipstick / uPCR instead of uACR
#   * PHQ-9 / GAD-7 with unanswered items
# =============================================================================
suppressPackageStartupMessages({
  library(dplyr); library(tidyr); library(purrr); library(readr); library(stringr)
})
set.seed(20261205)

TODAY <- as.Date("2026-12-05")   # "as-of" date for the demo
START <- as.Date("2026-07-06")   # first alignment date (model launched 2026-07-05)
OPS   <- as.Date("2026-10-01")   # scenario: data operations go live (weekly worklist, day-60 list,
                                 # pre-submission checks, outreach to lost patients)
OUT   <- "data-raw"
dir.create(OUT, showWarnings = FALSE)

clamp <- function(x, lo, hi) pmin(pmax(x, lo), hi)
rint  <- function(n, lo, hi) floor(runif(n, lo, hi + 1))          # integer uniform, inclusive
traj  <- function(v0, eff, tau, t) v0 - eff * (1 - exp(-pmax(t, 0) / tau))

# ---- reference tables --------------------------------------------------------
# 20 urgent-care centers in 3 states, grouped into 7 types. Names are generic on purpose;
# a local-only override file can map site_id to real center names for a private demo.
#   w      share of ACCESS alignments (Medicare FFS volume)        [assumption]
#   q      operational reach: device logistics, distance from hub  [assumption]
#   dual_p share dual-eligible (Medicare + Medicaid)               [assumption]
#   lang_p share needing non-English PROMs                         [assumption]
#   subst_p share with substitute services billed elsewhere        [assumption]
#   ma     Medicare Advantage + other plan share, state level      [KFF, 2024]
sites <- tibble::tribble(
  ~site_id, ~site_name,        ~state, ~county,      ~region,          ~archetype,                 ~w,    ~q,   ~dual_p, ~lang_p, ~subst_p, ~kg_p,
  "S01",    "Manhattan A",     "NY",   "New York",   "Manhattan",      "Residential, older",       .085,  .97,  .12,     .05,     .03,      .04,
  "S02",    "Manhattan B",     "NY",   "New York",   "Manhattan",      "Residential, older",       .085,  .97,  .10,     .05,     .03,      .04,
  "S03",    "Manhattan C",     "NY",   "New York",   "Manhattan",      "Commuter",                 .025,  .95,  .10,     .05,     .03,      .04,
  "S04",    "Manhattan D",     "NY",   "New York",   "Manhattan",      "Commuter",                 .022,  .95,  .08,     .05,     .03,      .04,
  "S05",    "Manhattan E",     "NY",   "New York",   "Manhattan",      "Commuter",                 .025,  .95,  .10,     .06,     .03,      .04,
  "S06",    "Manhattan F",     "NY",   "New York",   "Manhattan",      "Commuter",                 .025,  .95,  .12,     .08,     .03,      .04,
  "S07",    "Manhattan G",     "NY",   "New York",   "Upper Manhattan","High-need, multilingual",  .060,  .80,  .45,     .35,     .03,      .05,
  "S08",    "Manhattan H",     "NY",   "New York",   "Upper Manhattan","High-need, multilingual",  .060,  .82,  .42,     .35,     .03,      .05,
  "S09",    "Brooklyn A",      "NY",   "Kings",      "Brooklyn",       "Outer borough",            .050,  .96,  .12,     .05,     .03,      .04,
  "S10",    "Brooklyn B",      "NY",   "Kings",      "Brooklyn",       "Outer borough",            .045,  .93,  .25,     .08,     .03,      .04,
  "S11",    "Queens A",        "NY",   "Queens",     "Queens",         "Outer borough",            .055,  .95,  .20,     .15,     .03,      .06,
  "S12",    "Queens B",        "NY",   "Queens",     "Queens",         "High-need, multilingual",  .070,  .84,  .40,     .25,     .03,      .05,
  "S13",    "Hudson Valley",   "NY",   "Rockland",   "NY State",       "Suburban / upstate",       .060,  .92,  .25,     .15,     .03,      .04,
  "S14",    "Capital Region",  "NY",   "Albany",     "NY State",       "Suburban / upstate",       .055,  .88,  .08,     .02,     .03,      .03,
  "S15",    "New Jersey A",    "NJ",   "Union",      "New Jersey",     "New Jersey",               .045,  .93,  .18,     .12,     .04,      .03,
  "S16",    "New Jersey B",    "NJ",   "Essex",      "New Jersey",     "New Jersey",               .050,  .95,  .08,     .05,     .04,      .03,
  "S17",    "New Jersey C",    "NJ",   "Passaic",    "New Jersey",     "High-need, multilingual",  .055,  .82,  .40,     .40,     .04,      .05,
  "S18",    "New Jersey D",    "NJ",   "Atlantic",   "New Jersey",     "Distant from hub",         .050,  .86,  .12,     .05,     .04,      .03,
  "S19",    "South Florida A", "FL",   "Miami-Dade", "Florida",        "Florida, high MA",         .045,  .86,  .15,     .30,     .10,      .03,
  "S20",    "South Florida B", "FL",   "Miami-Dade", "Florida",        "Florida, high MA",         .040,  .84,  .25,     .35,     .10,      .03
) %>% mutate(rural_p = 0,
             mac = recode(state, NY = "JK (NGS)", NJ = "JL (Novitas)", FL = "JN (First Coast)"),
             hie = case_when(county == "Albany" ~ "Hixny", county == "Rockland" ~ "HealthlinkNY",
                             state == "NY" ~ "Healthix", state == "NJ" ~ "NJHIN", TRUE ~ "Florida HIE"),
             ma  = recode(state, NY = .522, NJ = .403, FL = .562))

# central care-coach team: each coach covers one or more centers
coaches <- tibble::tribble(
  ~coach_id, ~coach_name,    ~sites,                    ~cq,
  "C01",     "A. Rivera",    "S01,S02",                 .98,
  "C02",     "B. Thompson",  "S01,S02,S03",             .96,
  "C03",     "C. Nguyen",    "S03,S04,S05,S06",         .96,
  "C04",     "D. Goldberg",  "S07,S08",                 .95,
  "C05",     "E. Mensah",    "S07,S08,S12",             .93,
  "C06",     "F. Kowalski",  "S09,S10",                 .97,
  "C07",     "G. Duarte",    "S11,S12",                 .92,
  "C08",     "H. Sullivan",  "S13,S14",                 .94,
  "C09",     "I. Fernandez", "S15,S16",                 .96,
  "C10",     "J. Brooks",    "S17,S18",                 .88,
  "C11",     "K. Alvarez",   "S19,S20",                 .93,
  "C12",     "L. Park",      "S10,S11,S13",             .95
)
coach_sites <- coaches %>% separate_rows(sites, sep = ",") %>% rename(site_id = sites)
# clinician panels follow state licensure
panels <- tibble(site_id = sites$site_id,
                 panel = case_when(sites$region == "Manhattan" ~ "Dr. Lindqvist", sites$region == "Upper Manhattan" ~ "Dr. Ramos",
                                   sites$region == "Brooklyn" ~ "Dr. Okafor", sites$region == "Queens" ~ "Dr. Haddad",
                                   sites$region == "NY State" ~ "Dr. Moreau", sites$state == "NJ" ~ "Dr. Nakamura (NJ)",
                                   TRUE ~ "Dr. Castillo (FL)"))

# ---- patients ----------------------------------------------------------------
N <- 1650
pts <- tibble(pid = sprintf("P%05d", sample(10001:99999, N)),
              site_id = sample(sites$site_id, N, TRUE, sites$w)) %>%
  left_join(select(sites, site_id, site_name, state, q, rural_p, kg_p, dual_p, lang_p, subst_p), by = "site_id") %>%
  mutate(coach_id = map_chr(site_id, function(s) {
    cs <- coach_sites$coach_id[coach_sites$site_id == s]
    if (length(cs) == 1) cs else sample(cs, 1)
  })) %>%
  left_join(select(coaches, coach_id, coach_name, cq), by = "coach_id") %>%
  left_join(panels, by = "site_id") %>%
  mutate(
    age       = ifelse(runif(N) < 0.08, rint(N, 45, 64), pmin(65 + round(rgamma(N, 2, 0.22)), 96)),
    sex       = ifelse(runif(N) < 0.56, "F", "M"),
    race_eth  = sample(c("White NH", "Black NH", "Hispanic", "Asian", "Other/Unknown"), N, TRUE,
                       c(.38, .24, .26, .09, .03)),
    dual      = runif(N) < dual_p,
    lang      = runif(N) < lang_p,                                   # needs non-English PROMs
    rural     = runif(N) < rural_p,
    height_in = round(ifelse(sex == "F", rnorm(N, 63.5, 2.6), rnorm(N, 69, 2.8)), 1),
    e         = clamp(rbeta(N, 5, 1.8) * q * cq * (1 - .06 * dual) * (1 - .05 * lang), 0.12, 1),   # engagement
    qq        = q * cq,                                              # operational quality
    ltfu      = runif(N) < (0.015 + 0.09 * (1 - e)),
    dropout_day = ifelse(ltfu, rint(N, 25, 140), NA_integer_)
  )

# ---- tracks / alignments -------------------------------------------------------
prim   <- sample(c("eCKM", "CKM", "BH", "MSK"), N, TRUE, c(.40, .30, .15, .15))
second <- ifelse(runif(N) < 0.11,
                 ifelse(prim %in% c("eCKM", "CKM"), ifelse(runif(N) < 0.6, "BH", "MSK"),
                        ifelse(prim == "BH", "MSK", "BH")),
                 NA)
day_seq <- seq(START, TODAY - 4, by = "day")
launch <- runif(N) < .32                                   # existing panel moved into ACCESS at launch
a1 <- sample(day_seq, N, TRUE, 1 + 1.2 * seq_along(day_seq) / length(day_seq))
a1[launch] <- START + rint(sum(launch), 0, 24)

al <- bind_rows(
  tibble(pid = pts$pid, track = prim, align_date = a1, primary = TRUE),
  tibble(pid = pts$pid, track = second, align_date = pmin(a1 + rint(N, 0, 60), TODAY - 2), primary = FALSE) %>%
    filter(!is.na(track))
) %>%
  arrange(align_date) %>%
  mutate(aid = sprintf("A%05d", row_number()),
         period = case_when(track %in% c("eCKM", "CKM") & runif(n()) < .10 ~ "Follow-On",   # controlled at baseline
                            track == "BH" & runif(n()) < .08 ~ "Follow-On",                 # PHQ-9/GAD-7 < 10 with documented history
                            TRUE ~ "Initial"))

# ---- conditions (patient level, consistent with tracks) -----------------------
ptr <- al %>% group_by(pid) %>%
  summarise(cardio = first(track[track %in% c("eCKM", "CKM")], default = NA),
            has_bh = any(track == "BH"), has_msk = any(track == "MSK"),
            fo = any(period == "Follow-On" & track %in% c("eCKM", "CKM")),
            fo_bh = any(period == "Follow-On" & track == "BH"), .groups = "drop")

cond <- pts %>% select(pid) %>% left_join(ptr, by = "pid") %>%
  mutate(
    htn     = runif(N) < .78, dyslip = runif(N) < .60, prediab = runif(N) < .33, obese = runif(N) < .34,
    diab    = runif(N) < .62, ckd = sample(c(NA, "3a", "3b"), N, TRUE, c(.65, .22, .13)),
    ascvd   = runif(N) < .30,
    dep     = runif(N) < .72, anx = runif(N) < .55,
    pain_site = sample(c("back", "knee", "neck", "shoulder", "hip"), N, TRUE, c(.40, .25, .12, .13, .10))
  ) %>%
  mutate(
    # eCKM: no diabetes/CKD/ASCVD; must have HTN or >= 2 of dyslipidemia/obesity/prediabetes
    diab  = ifelse(cardio %in% "CKM", diab, FALSE),
    ckd   = ifelse(cardio %in% "CKM", ckd, NA),
    ascvd = ifelse(cardio %in% "CKM", ascvd, FALSE),
    prediab = ifelse(cardio %in% "eCKM", prediab, FALSE),
    htn   = ifelse(cardio %in% "eCKM" & !htn & (dyslip + obese + prediab) < 2, TRUE, htn),
    diab  = ifelse(cardio %in% "CKM" & !diab & is.na(ckd) & !ascvd, TRUE, diab),
    across(c(htn, dyslip, obese), ~ ifelse(is.na(cardio), FALSE, .x)),
    dep   = ifelse(has_bh, dep, FALSE), anx = ifelse(has_bh, anx, FALSE),
    dep   = ifelse(has_bh & !dep & !anx, TRUE, dep),
    pain_site = ifelse(has_msk, pain_site, NA)
  )

# ---- clinical parameters (truth used to generate measurements) -----------------
P <- pts %>% select(pid, e, qq, sex, height_in, site_id, kg_p) %>%
  left_join(cond, by = "pid") %>%
  mutate(
    n = n(), hm = height_in * 0.0254,
    sbp0    = case_when(fo ~ rnorm(n, 124, 5), htn ~ rnorm(n, 146, 10), TRUE ~ rnorm(n, 128, 8)),
    sbp_eff = ifelse(fo, rnorm(n, 1, 4), rnorm(n, 16 + 12 * e, 7)),
    bmi0    = ifelse(obese, rnorm(n, 32.5, 2.6), rnorm(n, 26.5, 2.4)),
    wt0_lb  = bmi0 * hm^2 * 2.20462,
    wt_eff  = rnorm(n, 4.5 + 6 * e, 2.6),                       # % loss at plateau
    a1c0    = case_when(diab ~ clamp(rnorm(n, 8.0, 1.0), 6.6, 12), prediab ~ clamp(rnorm(n, 6.05, .17), 5.7, 6.4),
                        TRUE ~ rnorm(n, 5.4, .25)),
    a1c_eff = case_when(diab ~ rnorm(n, .55 + .8 * e, .5), prediab ~ rnorm(n, .1, .15), TRUE ~ 0),
    ldl0    = ifelse(dyslip | ascvd, clamp(rnorm(n, 140, 24), 90, 230), rnorm(n, 102, 18)),
    ldl_eff = rnorm(n, 22 + 24 * e, 14),                         # statin start / titration
    egfr0   = case_when(ckd %in% "3a" ~ clamp(rnorm(n, 52, 4), 45, 59), ckd %in% "3b" ~ clamp(rnorm(n, 38, 4), 30, 44),
                        TRUE ~ clamp(rnorm(n, 80, 12), 60, 120)),
    uacr0   = rlnorm(n, log(45), 1.1),
    phq0    = case_when(fo_bh ~ clamp(round(rnorm(n, 6, 1.8)), 1, 9), dep ~ clamp(round(rnorm(n, 14.5, 3)), 10, 27), TRUE ~ clamp(round(rnorm(n, 6.5, 2)), 0, 9)),
    phq_eff = ifelse(fo_bh, rnorm(n, 1, 1.5), rnorm(n, 5.5 + 4.5 * e, 3)),
    gad0    = case_when(fo_bh ~ clamp(round(rnorm(n, 5.5, 1.8)), 1, 9), anx ~ clamp(round(rnorm(n, 13, 2.8)), 10, 21), TRUE ~ clamp(round(rnorm(n, 6, 2)), 0, 9)),
    gad_eff = ifelse(fo_bh, rnorm(n, 1, 1.5), rnorm(n, 4.5 + 4 * e, 2.8)),
    pi0     = rnorm(n, 62, 4.5), pi_eff = rnorm(n, 4.2 + 4 * e, 2.5),
    pf0     = rnorm(n, 38, 4.5), pf_eff = rnorm(n, 4 + 4 * e, 2.5),
    nrs0    = clamp(round(rnorm(n, 6.2, 1.5)), 2, 10), nrs_eff = rnorm(n, .8 + 1.4 * e, 1.6)
  ) %>% select(-n)

A <- al %>% left_join(select(pts, pid, e, qq, ltfu, dropout_day, kg_p), by = "pid")

# ---- measurement occasions ------------------------------------------------------
occ_days <- function(b0, end_day, e, cardio, ops_day, pause = NULL) {
  d <- b0; out <- integer(0)
  while (d <= end_day) {
    if (!is.null(pause) && d > pause[1] && d < pause[2]) { d <- pause[2]; next }
    out <- c(out, d)
    post <- d >= ops_day
    d <- d + if (cardio) {
      if (post) 5 + round(rexp(1, 1 / (3 + 9 * (1 - e)))) else 7 + round(rexp(1, 1 / (6 + 30 * (1 - e))))
    } else {
      if (post) 7 + round(rexp(1, 1 / (4 + 10 * (1 - e)))) else 10 + round(rexp(1, 1 / (10 + 30 * (1 - e))))
    }
  }
  out
}

occ <- vector("list", nrow(A)); labs <- vector("list", nrow(A))
for (i in seq_len(nrow(A))) {
  a <- A[i, ]; p <- P[P$pid == a$pid, ]
  end_day <- as.integer(TODAY - a$align_date)
  ops_day <- as.integer(OPS - a$align_date)
  pause <- NULL
  if (isTRUE(a$ltfu)) {
    flag_day <- a$dropout_day + 45                                  # when the worklist would flag them
    reach <- max(flag_day, ops_day) + rint(1, 3, 14)                 # outreach starts once ops are live
    if (reach <= end_day && runif(1) < .6) pause <- c(a$dropout_day, reach)    # re-engaged
    else end_day <- min(end_day, a$dropout_day)
  }
  late_p <- (0.02 + 0.18 * (1 - a$qq)) * ifelse(a$align_date + 60 >= OPS, 0.15, 1)   # day-60 list after launch
  late_base <- runif(1) < late_p
  b0 <- if (late_base) rint(1, 38, 95) else rint(1, 0, 14)
  cardio <- a$track %in% c("eCKM", "CKM")
  days <- occ_days(b0, end_day, a$e, cardio, ops_day, pause)
  if (length(days)) {
    t <- days
    if (cardio) {
      sbp <- traj(p$sbp0, p$sbp_eff, 45, t) + rnorm(length(t), 0, 4)
      wt  <- p$wt0_lb * (1 - traj(0, -p$wt_eff, 90, t) / 100) * (1 + rnorm(length(t), 0, .008))
      has_wt <- runif(length(t)) < ifelse(t >= ops_day, .97, .78); has_wt[1] <- TRUE   # weigh at every BP check after launch
      occ[[i]] <- bind_rows(
        tibble(aid = a$aid, pid = a$pid, measure = "BP", day = t, value = sbp),
        tibble(aid = a$aid, pid = a$pid, measure = "WT", day = t[has_wt], value = wt[has_wt]))
    } else if (a$track == "BH") {
      occ[[i]] <- bind_rows(
        tibble(aid = a$aid, pid = a$pid, measure = "PHQ9", day = t,
               value = clamp(round(traj(p$phq0, p$phq_eff, 55, t) + rnorm(length(t), 0, 1.6)), 0, 27)),
        tibble(aid = a$aid, pid = a$pid, measure = "GAD7", day = t,
               value = clamp(round(traj(p$gad0, p$gad_eff, 55, t) + rnorm(length(t), 0, 1.5)), 0, 21)))
    } else {
      occ[[i]] <- bind_rows(
        tibble(aid = a$aid, pid = a$pid, measure = "PI", day = t, value = round(traj(p$pi0, p$pi_eff, 50, t) + rnorm(length(t), 0, 1.8), 1)),
        tibble(aid = a$aid, pid = a$pid, measure = "PF", day = t, value = round(traj(p$pf0, -p$pf_eff, 50, t) + rnorm(length(t), 0, 1.8), 1)),
        tibble(aid = a$aid, pid = a$pid, measure = "NRS", day = t,
               value = clamp(round(traj(p$nrs0, p$nrs_eff, 50, t) + rnorm(length(t), 0, .9)), 0, 10)))
    }
  }
  # ---- labs (cardio tracks only) ----
  if (cardio) {
    prior <- runif(1) < .55
    stale <- runif(1) < .04
    lday <- if (prior) -rint(1, 10, 330) else b0 + rint(1, 0, 10)
    if (stale) lday <- -rint(1, 380, 700)
    lab_tests <- c("A1C", "LDL", if (p$diab || !is.na(p$ckd)) c("EGFR", "UACR"))
    mk <- function(day, tests, src, kind) {
      t <- pmax(day, 0)
      tibble(aid = a$aid, pid = a$pid, measure = tests, day = day, src = src, kind = kind,
             value = map_dbl(tests, function(m) switch(m,
               A1C  = round(traj(p$a1c0, p$a1c_eff, 80, t) + rnorm(1, 0, .1), 1),
               LDL  = round(traj(p$ldl0, p$ldl_eff, 50, t) + rnorm(1, 0, 6)),
               EGFR = round(p$egfr0 + rnorm(1, 0, 3)),
               UACR = round(p$uacr0 * exp(rnorm(1, 0, .2)), 1))))
    }
    if (lday <= end_day) {
      src <- sample(c("Reference Lab A", "Reference Lab B", "HIE", "POC (CLIA-waived)", "Patient-reported"), 1,
                    prob = c(.35, .25, .30, .07, .03))
      L <- mk(lday, lab_tests, src, "baseline")
      L$method <- ifelse(L$measure == "UACR", sample(c("quantitative", "dipstick", "uPCR"), nrow(L), TRUE, c(.9, .065, .035)), NA)
      bad <- src == "Patient-reported" || stale || any(L$method %in% c("dipstick", "uPCR"))
      if (bad && runif(1) < .72) {                       # clinic re-draws labs after noticing
        rd <- max(lday, b0) + rint(1, 5, 25)
        if (rd <= end_day) {
          L2 <- mk(rd, lab_tests, sample(c("Reference Lab A", "Reference Lab B"), 1), "redraw")
          L2$method <- ifelse(L2$measure == "UACR", "quantitative", NA)
          L <- bind_rows(L, L2)
        }
      }
      fu <- rint(1, 85, 150)
      if (runif(1) < .5 * a$e && fu <= end_day) {
        L3 <- mk(fu, intersect(lab_tests, c("A1C", "LDL")), sample(c("Reference Lab A", "Reference Lab B", "HIE"), 1), "follow-up")
        L3$method <- NA
        L <- bind_rows(L, L3)
      }
      labs[[i]] <- L
    }
  }
}
occ  <- bind_rows(occ)  %>% left_join(select(A, aid, align_date, qq), by = "aid") %>% left_join(select(pts, pid, lang), by = "pid") %>% mutate(date = align_date + day,
  post = date >= OPS)
labs <- bind_rows(labs) %>% left_join(select(A, aid, align_date), by = "aid") %>% mutate(date = align_date + day)

# ---- per-occasion data-quality attributes ----------------------------------------
occ <- occ %>% mutate(
  n_read  = ifelse(measure == "BP",
                   ifelse(runif(n()) < (.04 + .25 * (1 - qq)) * ifelse(post, .5, 1), sample(1:2, n(), TRUE),
                          sample(3:6, n(), TRUE, c(.75, .12, .08, .05))), NA),
  bp_src  = ifelse(measure == "BP", ifelse(runif(n()) < (.02 + .20 * (1 - qq)) * ifelse(post, .4, 1), "manual_entry", "cellular_cuff"), NA),
  n_read  = ifelse(bp_src %in% "manual_entry", 1L, n_read),
  prom_incomplete = measure %in% c("PHQ9", "GAD7") & runif(n()) < (.03 + .10 * (1 - qq) + .10 * lang) * ifelse(post, .25, 1),   # translated app requires every item after launch
  sim_reason = case_when(
    bp_src %in% "manual_entry" ~ "R01",
    measure == "BP" & n_read < 3 ~ "R02",
    prom_incomplete ~ "R07",
    TRUE ~ NA_character_)
)
labs <- labs %>% mutate(sim_reason = case_when(
  src == "Patient-reported" ~ "R04",
  measure == "UACR" & method %in% c("dipstick", "uPCR") ~ "R06",
  TRUE ~ NA_character_))

# ---- required measure sets (same rules as the engine) ---------------------------
cond_of <- cond %>% select(pid, htn, dyslip, prediab, obese, diab, ckd, ascvd, dep, anx, pain_site)
base_measures <- function(track, c) switch(track,
  eCKM = c("BP", "WT", "A1C", "LDL"),
  CKM  = c("BP", "WT", "A1C", "LDL", if (c$diab || !is.na(c$ckd)) c("EGFR", "UACR")),
  BH   = c("PHQ9", "GAD7"),
  MSK  = c("PI", "PF", "NRS"))
q_measures <- function(track) switch(track, eCKM = c("BP", "WT"), CKM = c("BP", "WT"), BH = c("PHQ9", "GAD7"), MSK = c("PI", "PF", "NRS"))
lab_valid_days <- function(m, c) {
  if (m == "A1C") return(if (c$prediab || c$diab) 365 else 730)
  if (m == "LDL") return(if (c$dyslip) 365 else 730)          # CMS: 1 year for dyslipidemia only
  365
}
reason_text <- c(
  R01 = "BP manual entry not permitted (device transmission required)",
  R02 = "BP submission must average at least 3 readings",
  R03 = "Collection date outside 15-day validity window",
  R04 = "Patient-reported lab value not permitted",
  R05 = "Lab collection date outside clinical validity window",
  R06 = "uACR must be a quantitative test (dipstick/uPCR not accepted)",
  R07 = "Incomplete instrument (unanswered items)",
  R08 = "FHIR validation error: required element missing",
  R09 = "Beneficiary not found in alignment roster")

subs <- list(); k <- 0
add_sub <- function(aid, pid, track, m, type, cdate, sdate, val, reason) {
  k <<- k + 1
  subs[[k]] <<- tibble(aid = aid, pid = pid, track = track, measure = m, submission_type = type,
                       collected_on = cdate, submitted_on = sdate, value = val,
                       status = ifelse(is.na(reason), "ACCEPTED", "REJECTED"), reject_code = reason)
}
would_fail <- function(m, cand, sdate, c) {
  if (!is.na(cand$sim_reason)) return(TRUE)
  age <- as.integer(sdate - cand$date)
  if (m %in% c("A1C", "LDL", "EGFR", "UACR")) age > lab_valid_days(m, c) else age > 15
}
check <- function(m, cand, sdate, c) {
  r <- cand$sim_reason
  if (is.na(r)) {
    age <- as.integer(sdate - cand$date)
    if (m %in% c("A1C", "LDL", "EGFR", "UACR")) { if (age > lab_valid_days(m, c)) r <- "R05" }
    else if (age > 15) r <- "R03"
  }
  if (is.na(r) && runif(1) < ifelse(sdate >= OPS, .004, .02)) r <- sample(c("R08", "R09"), 1)
  r
}

occ_by  <- split(occ, occ$aid)
labs_by <- split(labs, labs$aid)
empty_occ <- occ[0, ]; empty_lab <- labs[0, ]
for (i in seq_len(nrow(A))) {
  a <- A[i, ]; c <- cond_of[cond_of$pid == a$pid, ]
  O  <- occ_by[[a$aid]];  if (is.null(O)) O <- empty_occ
  LB <- labs_by[[a$aid]]; if (is.null(LB)) LB <- empty_lab
  lag_mean <- if (a$align_date + 30 >= OPS) 1.5 + 3 * (1 - a$qq) else 2 + 9 * (1 - a$qq)
  bm <- base_measures(a$track, c)
  base_ok <- list()
  for (m in bm) {
    cands <- if (m %in% c("A1C", "LDL", "EGFR", "UACR")) filter(LB, measure == m, kind != "follow-up")
             else filter(O, measure == m)
    cands <- arrange(cands, date)
    j <- 1; tries <- 0
    while (j <= nrow(cands) && tries < 3) {
      cand <- cands[j, ]
      sdate <- max(cand$date, a$align_date) + round(rexp(1, 1 / lag_mean))
      if (sdate > TODAY) break
      if (sdate >= OPS && would_fail(m, cand, sdate, c) && runif(1) < .9 && j < nrow(cands)) { j <- j + 1; next }
      r <- check(m, cand, sdate, c); tries <- tries + 1
      add_sub(a$aid, a$pid, a$track, m, "baseline", cand$date, sdate, cand$value, r)
      if (is.na(r)) { base_ok[[m]] <- sdate; break }
      nxt <- which(cands$date > sdate)              # next occasion after the rejection
      if (!length(nxt)) break
      j <- min(nxt)
    }
  }
  # quarterly submissions (70-110 days after the prior accepted submission, per measure)
  pa_pre <- .72 + .27 * a$qq * sqrt(a$e)
  pa_post <- .93 + .065 * a$qq
  for (m in intersect(q_measures(a$track), names(base_ok))) {
    L <- base_ok[[m]]
    for (qn in 1:3) {
      open <- L + 70; close <- L + 110
      if (open > TODAY) break
      live <- close >= OPS + 7                                   # window worked from the weekly worklist
      if (runif(1) > ifelse(live, pa_post, pa_pre)) break        # window never worked -> missed
      inwin <- filter(O, measure == m, date >= open, date <= close, date <= TODAY) %>% arrange(date)
      if (nrow(inwin) && runif(1) < ifelse(live, .86 + .13 * a$qq, .55 + .4 * a$qq)) {   # fresh reading booked in the window
        att <- min(inwin$date[1] + rint(1, 0, 5), close)
      } else {
        att <- min(open + rint(1, 0, 25 + round(20 * (1 - a$qq))), close)
      }
      if (att > TODAY) break
      cands <- filter(O, measure == m, date <= att) %>% arrange(desc(date))
      if (!nrow(cands)) break
      if (att >= OPS && would_fail(m, cands[1, ], att, c) && runif(1) < .95) {   # caught before sending
        ok <- which(map_lgl(seq_len(nrow(cands)), ~ !would_fail(m, cands[.x, ], att, c)))
        if (length(ok)) {
          cands <- cands[c(ok[1], setdiff(seq_len(nrow(cands)), ok[1])), ]
        } else {                                             # no valid reading: coach books one, submit after it
          nv <- filter(O, measure == m, date > att, date <= close, date <= TODAY, is.na(sim_reason)) %>% arrange(date)
          if (nrow(nv) && nv$date[1] + 2 <= min(close, TODAY)) { att <- nv$date[1] + 2; cands <- nv[1, ] }
          else break                                       # check blocks a stale submission
        }
      }
      r <- check(m, cands[1, ], att, c)
      add_sub(a$aid, a$pid, a$track, m, "quarterly", cands$date[1], att, cands$value[1], r)
      if (is.na(r)) { L <- att; next }
      nx <- filter(O, measure == m, date > att, date <= close, date <= TODAY) %>% arrange(date)
      if (nrow(nx) && runif(1) < .7) {
        s2 <- nx$date[1] + rint(1, 0, 4)
        if (s2 <= close && s2 <= TODAY) {
          r2 <- check(m, nx[1, ], s2, c)
          add_sub(a$aid, a$pid, a$track, m, "quarterly", nx$date[1], s2, nx$value[1], r2)
          if (is.na(r2)) { L <- s2; next }
        }
      }
      break
    }
  }
}
subs <- bind_rows(subs) %>% arrange(submitted_on) %>%
  mutate(submission_id = sprintf("SUB%06d", row_number()),
         batch_id = paste0("FHIR-", format(submitted_on - as.integer(format(submitted_on, "%u")) + 1, "%Y%m%d")),
         reject_reason = unname(reason_text[reject_code]))

# =============================================================================
# Write raw extracts with realistic mess
# =============================================================================
std_d <- function(x) as.Date(lubridate::parse_date_time(x, orders = c("Ymd", "mdY", "dbY"), quiet = TRUE))
mess_id <- function(x) {
  u <- runif(length(x))
  case_when(u < .70 ~ x, u < .80 ~ tolower(x), u < .88 ~ paste0(" ", x, " "),
            u < .95 ~ sub("^P", "P-", x), TRUE ~ sub("^P", "", x))
}
mess_date <- function(d) {
  u <- runif(length(d))
  ifelse(u < .70, format(d, "%Y-%m-%d"), ifelse(u < .90, format(d, "%m/%d/%Y"), format(d, "%d-%b-%Y")))
}
site_variants <- function(s) {
  u <- runif(length(s))
  ifelse(u < .75, s, ifelse(u < .88, toupper(gsub(" - ", " ", s)), gsub(" - ", "/", s)))
}
track_variants <- c(eCKM = "eCKM|ECKM|Early CKM", CKM = "CKM|ckm|Cardio-Kidney-Metabolic",
                    BH = "BH|Behavioral Health|bh", MSK = "MSK|Musculoskeletal|msk")
pick_variant <- function(t) map_chr(t, function(x) { v <- strsplit(track_variants[[x]], "\\|")[[1]]; sample(v, 1, prob = c(.7, .2, .1)) })

icd <- function(c) {
  codes <- c(if (c$htn) "I10", if (c$dyslip) "E78.5", if (c$prediab) "R73.03", if (c$obese) "E66.9",
             if (c$diab) "E11.9", if (!is.na(c$ckd)) ifelse(c$ckd == "3a", "N18.31", "N18.32"),
             if (c$ascvd) "I25.10", if (c$dep) sample(c("F32.1", "F33.1"), 1), if (c$anx) "F41.1",
             if (!is.na(c$pain_site)) switch(c$pain_site, back = "M54.50", knee = "M25.561", neck = "M54.2",
                                             shoulder = "M25.511", hip = "M25.551"))
  paste(codes, collapse = ";")
}
dx <- cond_of %>% rowwise() %>% mutate(dx_codes = icd(pick(everything()))) %>% ungroup() %>% select(pid, dx_codes)

registry <- al %>% left_join(pts, by = "pid") %>% left_join(dx, by = "pid") %>%
  transmute(alignment_id = aid, patient_id = mess_id(pid),
            dob = mess_date(TODAY - round(age * 365.25) - rint(n(), 0, 364)),
            sex = ifelse(runif(n()) < .8, sex, ifelse(sex == "F", "Female", "Male")),
            race_ethnicity = race_eth, dual_eligible = ifelse(dual, "Y", "N"), rural = ifelse(rural, "Y", "N"),
            height_in, site = site_variants(site_name), care_coach = coach_name, clinician_panel = panel,
            track = pick_variant(track), period_type = period, alignment_date = mess_date(align_date), dx_codes)
dups <- registry[sample(nrow(registry), round(.025 * nrow(registry))), ] %>% mutate(patient_id = mess_id(sub("^ *[Pp]-?", "P", trimws(patient_id))))
xsite <- registry %>% filter(!duplicated(sub("^ *[Pp]-?", "", trimws(toupper(patient_id))))) %>%
  slice_sample(prop = .035) %>%
  mutate(alignment_id = sprintf("A9%04d", row_number()),
         site = map_chr(site, function(x) sample(setdiff(sites$site_name, x), 1)),
         alignment_date = mess_date(std_d(alignment_date) + rint(n(), 3, 40)))
registry <- bind_rows(registry, dups, xsite) %>% slice_sample(prop = 1)
write_csv(registry, file.path(OUT, "ehr_registry_export.csv"))

# eligibility / roster checks (CMS eligibility API responses)
elig <- pts %>% select(pid) %>% mutate(u = runif(n())) %>%
  filter(u < .047) %>%
  mutate(result = case_when(u < .012 ~ "MEDICARE_ADVANTAGE_ENROLLED", u < .016 ~ "HOSPICE_ELECTION", u < .018 ~ "PACE_ENROLLED",
                            u < .022 ~ "ESRD_DIALYSIS", u < .032 ~ "MOVED_OUT_OF_SERVICE_AREA",
                            TRUE ~ "BENEFICIARY_UNALIGNED")) %>%                     # opt-out: stays in OAR denominator
  left_join(al %>% group_by(pid) %>% summarise(a0 = min(align_date)), by = "pid") %>%
  mutate(check_date = pmin(a0 + rint(n(), 20, 120), TODAY - 1)) %>%
  transmute(patient_id = pid, check_date = format(check_date), result)
write_csv(elig, file.path(OUT, "cms_eligibility_checks.csv"))

# BP: reading-level device feed
bp_occ <- occ %>% filter(measure == "BP")
bp <- bp_occ %>% mutate(occ_id = row_number()) %>%
  uncount(n_read, .remove = FALSE, .id = "k") %>%
  mutate(sbp = round(value + rnorm(n(), 0, 6)),
         dbp = round(clamp(0.55 * sbp + 8 + rnorm(n(), 0, 5), 50, 120)),
         pulse = round(rnorm(n(), 74, 9)),
         measured_at = as.POSIXct(date) + 3600 * 7 + (occ_id %% 12) * 3600 + k * 120)
extra <- bp %>% slice_sample(prop = .012) %>%           # extra typo / swapped readings
  mutate(u = runif(n()),
         sbp2 = ifelse(u < .4, sbp * 10, ifelse(u < .6, round(sbp / 10), dbp)),
         dbp  = ifelse(u >= .6, sbp, dbp), sbp = sbp2, measured_at = measured_at + 30) %>% select(-u, -sbp2)
bp_raw <- bind_rows(bp, extra) %>% arrange(measured_at) %>%
  transmute(reading_id = sprintf("R%07d", row_number()), patient_id = mess_id(pid),
            measured_at = format(measured_at, "%Y-%m-%d %H:%M:%S"), systolic = sbp, diastolic = dbp, pulse,
            source = bp_src, device_id = ifelse(source == "cellular_cuff", paste0("CUFF-", substr(pid, 2, 6)), NA))
write_csv(bp_raw, file.path(OUT, "device_bp_readings.csv"))

# weights
wt_raw <- occ %>% filter(measure == "WT") %>% left_join(select(A, aid, kg_p), by = "aid") %>%
  mutate(kg = runif(n()) < kg_p,
         weight = ifelse(kg, round(value / 2.20462, 1), round(value, 1)),
         unit = ifelse(kg, sample(c("kg", "KG"), n(), TRUE), sample(c("lb", "lbs", "LB"), n(), TRUE, c(.6, .3, .1))),
         source = sample(c("bluetooth_scale", "self_report", "clinic_scale"), n(), TRUE, c(.6, .25, .15))) %>%
  transmute(patient_id = mess_id(pid), measured_on = mess_date(date), weight, unit, source)
write_csv(wt_raw, file.path(OUT, "weights.csv"))

# labs
lab_names <- list(A1C = c("HbA1c", "Hemoglobin A1c", "HGBA1C"), LDL = c("LDL-C (calc)", "LDL Cholesterol", "LDL"),
                  EGFR = c("eGFR (CKD-EPI 2021)", "eGFR"), UACR = c("Urine Albumin/Creatinine Ratio", "uACR", "Microalbumin/Creat"))
loinc <- c(A1C = "4548-4", LDL = "13457-7", EGFR = "98979-8", UACR = "9318-7")
units <- c(A1C = "%", LDL = "mg/dL", EGFR = "mL/min/1.73m2", UACR = "mg/g")
lab_raw <- labs %>% mutate(
  test_name = map_chr(measure, ~ sample(lab_names[[.x]], 1)),
  mmol = measure == "LDL" & runif(n()) < .08,
  value = ifelse(mmol, round(value / 38.67, 2), value),
  unit = ifelse(mmol, "mmol/L", units[measure]),
  value = ifelse(measure == "UACR" & method %in% "dipstick", NA, value),
  result_text = ifelse(measure == "UACR" & method %in% "dipstick", sample(c("1+", "2+", "trace"), n(), TRUE), NA)) %>%
  transmute(patient_id = mess_id(pid), test_name, loinc = loinc[measure], value, unit, result_text,
            collected_on = mess_date(date), source = src, method)
write_csv(lab_raw, file.path(OUT, "labs_hie_results.csv"))

# PROMs — PHQ-9 / GAD-7 at item level, PROMIS as T-scores, NRS as integer
items_for <- function(total, k) {           # distribute a total score across k items scored 0-3
  x <- rep(0L, k); t <- min(total, 3 * k)
  while (t > 0) { j <- sample(which(x < 3), 1); x[j] <- x[j] + 1L; t <- t - 1 }
  x
}
prom <- occ %>% filter(measure %in% c("PHQ9", "GAD7", "PI", "PF", "NRS"))
item_mat <- matrix(NA_integer_, nrow(prom), 9, dimnames = list(NULL, paste0("item_", 1:9)))
for (r in which(prom$measure %in% c("PHQ9", "GAD7"))) {
  k <- ifelse(prom$measure[r] == "PHQ9", 9, 7)
  x <- items_for(prom$value[r], k)
  if (prom$prom_incomplete[r]) x[sample(k, sample(1:2, 1))] <- NA
  item_mat[r, 1:k] <- x
}
prom_raw <- bind_cols(prom, as_tibble(item_mat)) %>%
  transmute(patient_id = mess_id(pid),
            instrument = recode(measure, PHQ9 = "PHQ-9", GAD7 = "GAD-7", PI = "PROMIS Pain Interference 6a",
                                PF = "PROMIS Physical Function 6b", NRS = "NRS Pain Intensity"),
            administered_on = mess_date(date), mode = sample(c("app", "phone", "in_clinic"), n(), TRUE, c(.55, .3, .15)),
            t_score = ifelse(measure %in% c("PI", "PF"), value, NA), score = ifelse(measure == "NRS", value, NA),
            across(starts_with("item_")))
write_csv(prom_raw, file.path(OUT, "prom_responses.csv"))

# CMS FHIR submission log (as returned by the Data Reporting API)
write_csv(subs %>% transmute(submission_id, batch_id, alignment_id = aid, patient_id = pid, track, measure,
                             submission_type, collected_on, submitted_on, value = round(value, 1),
                             status, reject_code, reject_reason),
          file.path(OUT, "cms_submission_log.csv"))

# BCDA claims: substitute services furnished by non-ACCESS providers
sub_codes <- list(eCKM = c("99454", "Remote physiologic monitoring device supply (illustrative)"),
                  CKM  = c("99454", "Remote physiologic monitoring device supply (illustrative)"),
                  BH   = c("90791", "Psychiatric diagnostic evaluation"),
                  MSK  = c("97161", "Physical therapy evaluation, low complexity"))
bcda <- A %>% left_join(select(pts, pid, subst_p), by = "pid") %>% filter(runif(n()) < subst_p) %>%
  mutate(claim_date = align_date + floor(runif(n()) * as.integer(TODAY - align_date))) %>%
  transmute(patient_id = pid, alignment_id = aid, claim_date = format(claim_date),
            hcpcs = map_chr(track, ~ sub_codes[[.x]][1]), description = map_chr(track, ~ sub_codes[[.x]][2]),
            rendering_provider = "non-ACCESS Medicare provider")
write_csv(bcda, file.path(OUT, "bcda_substitute_claims.csv"))

cat(sprintf("Simulated %d patients, %d alignments, %d BP readings, %d labs, %d PROMs, %d submissions\n",
            N, nrow(A), nrow(bp_raw), nrow(lab_raw), nrow(prom_raw), nrow(subs)))

# =============================================================================
# Site master, enrollment funnel by center, and the simulation assumptions
# =============================================================================
write_csv(select(sites, site_id, site_name, state, county, region, archetype, mac, hie), file.path(OUT, "site_master.csv"))

# funnel: Medicare patients seen -> Original Medicare -> qualifying condition -> offered -> enrolled
enrolled <- pts %>% count(site_id, name = "enrolled")
funnel <- sites %>% select(site_id, ma, q) %>% left_join(enrolled, by = "site_id") %>%
  mutate(enrolled = coalesce(enrolled, 0L),
         accept = clamp(rnorm(n(), .62, .04), .5, .75),
         offer  = clamp(.45 + .4 * q + rnorm(n(), 0, .03), .5, .9),
         qual   = clamp(rnorm(n(), .55, .03), .45, .65),
         consented = round(enrolled / .9),                 # RFA: 90:10 intervention-to-control in year 1
         control = consented - enrolled,
         offered = round(consented / accept),
         qualifying = round(offered / offer),
         original_medicare = round(qualifying / qual),
         medicare_seen = round(original_medicare / (1 - ma))) %>%
  select(site_id, medicare_seen, original_medicare, qualifying, offered, consented, control, enrolled)
write_csv(funnel, file.path(OUT, "site_enrollment_funnel.csv"))

assumptions <- tibble::tribble(
  ~area,          ~parameter,                                   ~value,                                    ~basis,
  "Network",      "Centers",                                    "20 (14 NY, 4 NJ, 2 FL)",                  "Public center list, Dec 2026",
  "Network",      "Medicare Advantage + other plan share",      "NY 52%, NJ 40%, FL 56%",                  "KFF State Health Facts, 2024",
  "Network",      "Medicare billing contractor (MAC)",          "NY JK, NJ JL, FL JN",                     "CMS MAC jurisdictions",
  "Enrollment",   "Beneficiaries / alignments",                 "1,650 / about 1,850",                     "Assumption: year-1 scale",
  "Enrollment",   "Launch wave in July",                        "32% of beneficiaries",                    "Assumption: existing chronic patients moved in",
  "Enrollment",   "Qualifying condition among Original Medicare","about 55%",                              "Assumption",
  "Enrollment",   "Offered, accepted",                          "50–90% offered, about 62% accept",        "Assumption",
  "Enrollment",   "Randomized to CMS control group",            "10% of consenting beneficiaries",         "CMS ACCESS RFA p.39 (90:10 in year 1)",
  "Eligibility",  "Exclusions during care period",              "MA, hospice, PACE, ESRD dialysis, moved: 2.7%", "Rules per CMS; rates are assumptions",
  "Eligibility",  "Beneficiary-initiated unalignment (opt-out)", "1.5%, kept in OAR denominator",          "Rule per CMS; rate is an assumption",
  "Population",   "BH Follow-On (baseline PHQ-9/GAD-7 under 10)", "8% of BH alignments",                    "Rule per CMS; rate is an assumption",
  "Population",   "Dual-eligible share by center",              "8–45%",                                   "Assumption by center type",
  "Population",   "Non-English questionnaire need",             "2–40%",                                   "Assumption by center type",
  "Clinical",     "SBP drop at plateau",                        "16–28 mmHg, half-life about 30 days",     "Assumption, in range of RPM trials",
  "Clinical",     "Weight loss at plateau",                     "4.5–10.5%",                               "Assumption",
  "Clinical",     "PHQ-9 / GAD-7 improvement",                  "6–10 / 4.5–8.5 points",                   "Assumption, in range of collaborative care",
  "Operations",   "Data operations launch",                     "Oct 1, 2026",                             "Scenario",
  "Operations",   "Reading cadence before / after launch",      "7–36 days / 5–14 days",                   "Scenario",
  "Operations",   "Dropout (no reading for 45+ days)",          "2–10% by engagement; 60% re-engaged",     "Scenario",
  "Payment",      "Allowed amounts, withhold, adjustment",      "Per CMS ACCESS RFA and payment table",    "CMS",
  "Payment",      "Substitute services billed elsewhere",       "3–4% NY/NJ, 10% FL",                      "Assumption"
)
write_csv(assumptions, file.path(OUT, "simulation_assumptions.csv"))

