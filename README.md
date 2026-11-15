# EduPilot AI Academy UI prototype

A responsive, static UI prototype mapping all 53 proposed screens in the Academy-only UI/UX specification. This is a front-end demonstration, not a production application. No framework, package installation, backend, AI service, authentication provider, payment provider, or video service is required.

## Open the prototype

Open `index.html` in a modern browser. Sign-in offers Student, Parent & Family, and Staff/Admin portals. Parent sign-in opens one unified family workspace with Academy learner linking, progress, classes, plans, checkout and invoices, plus Home School profile setup, separate consent choices, baseline checks, ILP proposal and approval, daily schedule, portfolio review, family reports, mentor requests, and exam-pathway guidance. Home School routes are grouped under this same Parent portal; the approved-plan flow still unlocks child-facing day, lesson, projects, portfolio, and help views. Signup offers parent/guardian and adult educator demo journeys. The authentication screens share a responsive branded layout and display sample credentials with a one-click fill action. Demo credentials are validated in the browser only; they do not authenticate accounts or protect portal data. Use **Log out** to return to the matching portal's sign-in page.

### Demo logins

| Portal / role | Demo email | Password |
| --- | --- | --- |
| Student | `ayaan@student.demo` | `Learn123!` |
| Parent / guardian | `guardian@family.demo` | `Family123!` |
| Tutor | `sara@tutor.demo` | `Tutor123!` |
| Academy admin | `admin@academy.demo` | `Admin123!` |
| Content expert | `content@academy.demo` | `Content123!` |
| Finance admin | `finance@academy.demo` | `Finance123!` |
| System admin | `system@academy.demo` | `System123!` |

The student login also accepts learner ID `STU-1001` with the student password. These are public, hard-coded demo credentials for this front-end prototype only. Signup, password recovery, and login do not create or modify real accounts, send email, or connect to a server.

The sidebar keeps the same shared app-shell layout across workspaces and presents role-specific navigation. Academy operations, finance, system, content, tutor, and student screens remain in their respective workspaces. Academy Parent and Home School guardian features now share one Parent portal navigation and sign-in, with distinct sections for each workflow. The **All 53 demo screens** shortcut has been removed from portal sidebars; the Academy directory page and its mapped routes remain available as a navigation aid.

Documented Academy actions have local demo behavior: the eight-question sample assessment saves answers between questions, supports previous/next navigation, and shows an illustrative score without awarding a grade; result-review requests, academic support requests and class reminders are recorded only in the current browser session, and workspace forms retain their values and show a demo status after saving. Profile text-size and reduced-motion preferences apply in the browser. These actions never send messages, charge a payment, change entitlements, publish a grade, or contact an external service.

The Student live-learning flow connects the sample class calendar, reminder, class details, simulated readiness check, mock classroom controls, and attendance status. Leaving the sample classroom records a local attendance entry reflected by the calendar and attendance view. The camera and microphone toggles are visual only; no devices, network checks, live meetings, or recordings are accessed or created.

The unified Parent portal connects the demo learner link, family dashboard and report to Student learning activity, sample class attendance, selected plan, and checkout-preview history, while also providing the existing Home School guardian setup, planning, portfolio, report, mentor and exam guidance routes from the same sign-in and sidebar. Guardians can add/remove the fictional learner link, select a sample plan, and save a non-binding checkout preview that appears in the invoice history without issuing an invoice, taking payment, or activating access. Parent portal state is stored in `edupilotParentDemo` session storage; learner linking is not identity or relationship verification, and report activity is not validated academic evidence.

The Student portal also supports mock course selection and enrollment requests, lesson completion, adding/completing/removing study-plan activities, a three-question practice set with resettable sample answers, and tutor prompts with a fixed illustrative response. Shared student status appears on the dashboard, course detail, and progress views. These actions are stored in `edupilotLearningDemo` session storage; practice does not create grades or mastery evidence, and tutor responses are not AI-generated.

The Student course catalog supports demo search and filters by board, grade, subject, and language. Each course can be selected independently and has its own session-only enrollment request; requests appear in the Parent family report and Academy enrollment review queue. The Student progress view also summarizes completed demo activity and pending course requests without presenting them as verified mastery. Search fields and status selectors on record-based operations screens filter the currently visible sample records.

Tutor scheduling and rubric reviews, curriculum and content decisions, finance reconciliation and refund decisions, and access/safety reviews also retain their relevant demo form details in the shared session-only workflow history. Related Tutor, Academy, Finance, and System screens can show those records without implying they were sent to a service or changed authoritative data.

The supplied EduPilot Home Schooling logo is used in the sidebar, splash screen, and authentication screens. Its image asset is stored at `assets/edupilot-logo.jpeg`.

Interactive course cards and navigation lists use a consistent leading icon, readable label, and trailing arrow cue where the item opens another screen. Informational rows retain their status or context icon without implying they are links.

Portal cards use deeper multicolor blue, cyan, teal, indigo and violet tints with dark readable text. Card icons use corresponding darker color accents with white glyphs. All workspaces share a deep navy-blue sidebar with high-contrast navigation, teal-blue hover states, and a multicolor active tab. The shared portal header uses a blue-to-teal gradient with white, high-contrast controls.

Portal typography uses larger, clearer navigation, headings, card labels, form fields, and supporting text for easier reading on desktop and mobile.

On devices with a mouse or trackpad, interactive cards and sidebar tabs lift and gently expand on hover. The effect respects reduced-motion preferences and is not applied to touch-only devices.

## Included screens

The 53 Academy screens cover identity and registration; child linking, consent and accessibility; student courses, diagnostics, lessons, tutor sources, practice, plans and mastery; assessments and result reviews; live-class scheduling, classroom preparation and sample recordings; family reports, plans, checkout and invoices; notifications and academic support; tutor workbench, roster, scheduling and marking; curriculum, content intake and approvals; question banking and assessment blueprints; and academy, finance, access, safety, AI monitoring and audit operations. Additional Home School guardian and child-learning workflows appear in the same Parent portal; they do not change the 53-screen Academy count.

Splash is an additional prototype entry screen, and the screen directory is a navigation aid rather than a specification screen. The Home School routes are additional demo workflows, not extra Academy specification screens.

All learner names, dates, courses, scores, status values, messages, invoice references, and operational metrics are fictitious demonstration data—not real learner records, an approved syllabus, official exam content, or live financial information. Home School workflow changes, Student learning, live-class and Parent portal demo state, assessment attempt and review-request data, and Academy workspace form outcomes are stored in browser session storage only and clear when the browser session ends. The assessment's displayed score is illustrative, the eight-question diagnostic is held in memory only and is not scored, and the Home School sample lesson gives illustrative feedback only and does not update mastery; parent verification of an offline portfolio entry is an attestation, not a grade. Student practice and fixed tutor responses are illustrative and do not create grades, validated evidence, or AI-generated guidance. No demo action sends data to a service. Nothing here verifies identities, guardian relationships, jurisdictional eligibility, permissions, grades, payments, refunds, content licenses, safety reports, or ERP integration status. AI, email/SMS, tutor messaging, attendance, video, payment processing, and production audit logging are not connected.
