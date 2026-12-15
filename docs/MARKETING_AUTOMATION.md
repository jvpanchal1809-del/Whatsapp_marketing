# Marketing Automation Guide

## Workflow Data Model
- `AutomationWorkflow` stores versioned DAG graphs with triggers (`CONTACT_CREATED`, `CONTACT_IMPORTED`, `ADDED_TO_GROUP`, `TAG_ADDED`, `EMAIL_CLICKED`, `EMAIL_REPLIED`, `FORM_SUBMITTED`, `CHATBOT_INQUIRY`, `CONVERSION`, `MANUAL`) and nodes (`TRIGGER`, `SEND_EMAIL`, `SEND_WHATSAPP`, `ADD_TAG`, `REMOVE_TAG`, `UPDATE_FIELD`, `WAIT`, `IF_ELSE`, `CREATE_CRM_LEAD`, `WEBHOOK`, `EXIT`).
- Starter templates (*Welcome Email Series*, *High-Intent Lead Nurturing*) load as `DRAFT` so they never fire until published.

## Persistent Execution (`automationEngineService.js`)
- `WorkflowExecution` tracks each enrolled contact's `currentNodeId`, `nextRunAt`, `stepsExecuted`, and `maxSteps = 50` (infinite loop guard).
- During execution, contacts who opt out or are suppressed exit automatically (`EXITED`).
- Receiving a non-auto human email reply in Unified Inbox (`unifiedInboxService.js`) exits active waiting workflows so sales follow-up is not overwritten by automated drip sequences.
- Due `WAITING` executions are advanced every 15s by `campaignWorker.js` (`processDueWorkflowExecutions`).
