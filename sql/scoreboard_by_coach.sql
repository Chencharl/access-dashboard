-- Coach scoreboard
-- Attainment = share of assessable beneficiaries currently meeting every required
-- OAP measure target with valid, on-time data ("if the care period closed today").
-- Assessable = baseline complete, still eligible, and past the first 70 days.
WITH base AS (
    SELECT
        a.coach,
        a.site_name,
        a.category,
        a.baseline_status,
        (SELECT COUNT(*) FROM exceptions e WHERE e.aid = a.aid) AS n_exceptions
    FROM alignments AS a
    WHERE a.category <> 'Excluded (eligibility)'
)
SELECT
    coach,
    MIN(site_name)                                                        AS site,
    COUNT(*)                                                              AS aligned,
    SUM(category IN ('On track','Off track','Data gap','Missed window','Lost to follow-up or opted out')) AS assessable,
    SUM(category = 'On track')                                            AS on_track,
    ROUND(1.0 * SUM(category = 'On track')
          / NULLIF(SUM(category IN ('On track','Off track','Data gap','Missed window','Lost to follow-up or opted out')), 0), 3)
                                                                          AS attainment_rate,
    SUM(category IN ('Data gap','Missed window','Lost to follow-up or opted out'))     AS data_problems,
    ROUND(1.0 * SUM(baseline_status = 'Complete')
          / NULLIF(SUM(baseline_status <> 'Pending'), 0), 3)              AS baseline_on_time_rate,
    SUM(n_exceptions)                                                     AS open_exceptions
FROM base
GROUP BY coach
ORDER BY attainment_rate ASC;
