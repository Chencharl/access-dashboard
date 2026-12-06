# Data dictionary

## Raw extracts (`data-raw/`, synthetic and deliberately messy)

| File | Grain | Key fields | Known issues injected |
|---|---|---|---|
| `ehr_registry_export.csv` | alignment | alignment_id, patient_id, dob, site, care_coach, clinician_panel, track, period_type, alignment_date, dx_codes (ICD-10) | ID formats, 3 date formats, site/track spellings, ~2.5% duplicate rows |
| `device_bp_readings.csv` | single BP reading | patient_id, measured_at, systolic, diastolic, source (cellular_cuff / manual_entry) | manual entry, < 3 readings per occasion, typos (×10, ÷10), swapped SBP/DBP |
| `weights.csv` | weight | patient_id, measured_on, weight, unit, source | lb/kg/lbs/KG mixed |
| `labs_hie_results.csv` | lab result | patient_id, test_name, loinc, value, unit, collected_on, source, method | name variants, LDL in mmol/L, patient-reported results, dipstick/uPCR for uACR, stale labs |
| `prom_responses.csv` | questionnaire | patient_id, instrument, administered_on, item_1..item_9, t_score, score | unanswered PHQ-9/GAD-7 items |
| `cms_submission_log.csv` | measure submission | alignment_id, measure, submission_type, collected_on, submitted_on, status, reject_code | — (CMS API response) |
| `cms_eligibility_checks.csv` | eligibility event | patient_id, check_date, result | MA enrollment, hospice, moved out of area |
| `bcda_substitute_claims.csv` | claim | alignment_id, claim_date, hcpcs | substitute services from non-ACCESS providers |

## Clean tables (`data/clean/`)

| Table | Grain | Notes |
|---|---|---|
| `alignments.csv` | alignment | standardized IDs/dates/site/track, condition flags from ICD-10 (htn, dyslip, prediab, obese, diab, ckd, ascvd, dep, anx, pain_site), age_group |
| `bp_occasions.csv` | patient × day × source | mean SBP/DBP of plausible readings, n_readings, valid, reason (R01 manual, R02 < 3 readings) |
| `weights.csv` | patient × day | wt_lb, bmi (from registry height), source |
| `labs.csv` | lab result | measure (A1C/LDL/EGFR/UACR), value in standard unit, valid, reason (R04 patient-reported, R06 non-quantitative uACR) |
| `proms.csv` | questionnaire | measure (PHQ9/GAD7/PI/PF/NRS), value (total or T-score), valid, reason (R07 incomplete) |
| `submissions.csv`, `eligibility.csv`, `substitute_claims.csv` | as raw | typed dates |
| `dq_log.csv` | rule | source, step, rule, n_in, n_affected, action |

## Rules engine output (`run_engine(D, asof)`)

- **status** (per alignment): day, baseline_status (Complete / Pending / Late / Overdue), category (see README), next_due, eop_due, days_since_contact, eligibility.
- **req** (per alignment × required measure): q (quarterly-required), eop (target-evaluated at period end), baseline value `b`, latest valid follow-up `v`, `m_status` (Met / Not met / Awaiting follow-up / Baseline only (success) / No baseline), quarterly window (`q_open`, `q_close`, `q_status`), freshness.
- **exc** (per alignment × exception type): BASE_PENDING, BASE_OVERDUE, Q_OPEN, Q_MISSED, STALE, INVALID, DRIFT, LTFU, ELIG with severity, due date and days left.

## Rejection / validity codes

| Code | Meaning |
|---|---|
| R01 | BP manual entry not permitted |
| R02 | BP must average ≥ 3 readings |
| R03 | Collected > 15 days before submission |
| R04 | Patient-reported lab not permitted |
| R05 | Lab outside clinical validity window |
| R06 | uACR must be quantitative |
| R07 | Incomplete instrument |
| R08 | FHIR validation error (technical) |
| R09 | Beneficiary not in alignment roster |
