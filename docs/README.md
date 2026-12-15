# Documentation — Factory Production Scheduling System (Masked Five)

## Team document
[Complete team documentation (PDF)](team/SDST_FactoryScheduling_Complete_Team_Documentation.pdf) · [Word](team/SDST_FactoryScheduling_Complete_Team_Documentation.docx) — Labs 2–7 merged into one baseline: vision, requirements, NFR, use cases and tests, architecture and ADRs, implementation, traceability, contributions.

## Individual Lab 7 detailed designs
Each member documents two use cases they own. Faculty numbers are on the first page of each document. Please read your own document and review the next member's document (review order is in Section 9 of the team document).

| Member | Faculty no | Use cases | Document |
|---|---|---|---|
| Mert Türkoğlu | 273224037 | UC-03 Create work order<br>UC-04 Import work orders from CSV | [PDF](individual/Mert_Turkoglu/SDST_Lab7_Mert_Turkoglu_Detailed_Design.pdf) · [Word](individual/Mert_Turkoglu/SDST_Lab7_Mert_Turkoglu_Detailed_Design.docx) |
| Arda Efe Turhan | — | UC-01 Assign work order and resolve conflicts<br>UC-05 Auto-plan a draft schedule | [PDF](individual/Arda_Efe_Turhan/SDST_Lab7_Arda_Efe_Turhan_Detailed_Design.pdf) · [Word](individual/Arda_Efe_Turhan/SDST_Lab7_Arda_Efe_Turhan_Detailed_Design.docx) |
| Beren Fıçıcı | 273224017 | UC-06 Record maintenance and flag affected jobs<br>UC-07 Report an urgent breakdown | [PDF](individual/Beren_Ficici/SDST_Lab7_Beren_Ficici_Detailed_Design.pdf) · [Word](individual/Beren_Ficici/SDST_Lab7_Beren_Ficici_Detailed_Design.docx) |
| Serhat Nazım Yeşilyurt | 273224032 | UC-02 Approve and publish schedule<br>UC-08 Report production progress | [PDF](individual/Serhat_Nazim_Yesilyurt/SDST_Lab7_Serhat_Nazim_Yesilyurt_Detailed_Design.pdf) · [Word](individual/Serhat_Nazim_Yesilyurt/SDST_Lab7_Serhat_Nazim_Yesilyurt_Detailed_Design.docx) |
| Eren Göktaş | 273224034 | UC-09 Check new order feasibility (capable-to-promise)<br>UC-10 Manage workshop staff (add / deactivate) | [PDF](individual/Eren_Goktas/SDST_Lab7_Eren_Goktas_Detailed_Design.pdf) · [Word](individual/Eren_Goktas/SDST_Lab7_Eren_Goktas_Detailed_Design.docx) |

## Diagrams
All figures are in [diagrams/](diagrams/) as SVG: `team_*` (C4 L1/L2, deployment, use cases, domain model), `UC-xx_class` / `UC-xx_sequence`, and `<Member>_c4_l3`.

## Evidence
[unit_tests.txt](evidence/unit_tests.txt) (118 passed) · [acceptance_run.txt](evidence/acceptance_run.txt) (74 passed). Re-run with `npm test` and `node scripts/acceptance.mjs`.
