# G-AXIS Campaigns — Cross-Module Connectivity Map

All core modules communicate directly via URL routes and query parameters backed by persistent MongoDB identifiers rather than disconnected silos.

| Source Module | Target Module | Handoff Route / Mechanism | Preserved Context |
| :--- | :--- | :--- | :--- |
| **Topbar Quick Create** | Campaigns / Contacts / A/B / Automation | `/campaigns/create`, `/contacts?tab=Import%20Contacts`, `/ab-tests`, `/automation` | Launches immediate creation flow |
| **Dashboard Insights** | Deliverability / Inbox / Ops / Campaigns | Action links generated dynamically by `companyDashboard` (`insights[].actionPath`) | Routes directly to affected screen |
| **Dashboard Upcoming Schedule** | Campaign Calendar | `/campaigns?view=calendar` | Opens Campaigns directly in Calendar view |
| **Contact 360° Modal** | Campaigns Wizard | `/campaigns/create?groupId=...` | Preselects `CONTACT_GROUP` audience matching the contact |
| **Contact 360° Modal** | Unified Reply Inbox | `/email-inbox?q=...` | Filters inbox threads by contact email/name |
| **Contact 360° Modal** | CRM Pipeline | Inline `POST /api/v1/crm/leads` | Creates qualified lead linked to `contactId` |
| **Template Preview Studio** | Campaigns Wizard | `/campaigns/create?templateId=...` | Preloads saved email HTML, subject, and design JSON |
| **Campaign Detail Audit Modal** | Reports & Intelligence | `/reports?campaignId=...` | Scopes KPIs, Recharts charts, funnel, and exports to campaign |
| **Campaign Detail Audit Modal** | Unified Reply Inbox | `/email-inbox?campaignId=...` | Filters reply threads attributed to the campaign |
| **Campaign Detail Audit Modal** | A/B Testing Studio | `/ab-tests?fromCampaign=...` | Opens 6-step Wizard prefilled with source campaign copy |
| **Unified Reply Inbox 2.0** | Contact 360° / CRM / Gyanvi AI | Modal open, `POST /email-inbox/threads/:id/create-crm-lead`, `POST /ai/reply-intent` | Threading (`In-Reply-To`/`References`), intent classification, CRM lead sync |
| **Forms & Landing Pages Studio** | Automation Builder | `/automation` link on Analytics tab | Guides follow-up workflow setup on `FORM_SUBMITTED` trigger |
| **Gyanvi AI Studio** | Campaigns Wizard | `/campaigns/create` button | Carries AI-checked copy readiness into campaign launch |
