-- A change type's default workflow must include CAB evaluation; skipping CAB now takes a
-- pre-approved change template or a change approver. Types that defaulted to a workflow
-- without CAB (the seeded "Standard" type) fall back to the normal workflow.
UPDATE "ChangeType"
SET "workflowId" = NULL
WHERE "workflowId" IN (SELECT "id" FROM "ChangeWorkflow" WHERE NOT ('cab' = ANY ("stages")));
