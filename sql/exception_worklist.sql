-- Weekly exception worklist
-- One row per open exception, routed to the care coach who owns the patient.
-- Ordered so the most expensive problems come first: Critical > High > Medium,
-- then by how soon the CMS window closes.
SELECT
    e.severity,
    e.type_label                    AS exception,
    a.coach                         AS owner,
    a.site_name                     AS site,
    a.aid                           AS alignment_id,
    a.pid                           AS patient_id,
    a.track,
    a.day + 1                       AS day_of_care_period,
    e.measure,
    e.detail,
    e.due_date,
    e.days_left,
    e.days_open
FROM exceptions AS e
JOIN alignments AS a USING (aid)
ORDER BY
    CASE e.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END,
    e.days_left IS NULL,
    e.days_left,
    a.coach;
