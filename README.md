# IEEE 33-Bus DG Optimization under Saudi Load Profiles

Graduation project (EEN 499), Department of Electrical Engineering, Faculty of Engineering Rabigh, King Abdulaziz University.

We studied where to place distributed generators (DGs) and how large they should be on the standard IEEE 33-bus radial feeder. The model applies four representative Saudi daily load profiles. The feeder is a benchmark and does not represent an actual Saudi network.

## The problem

Power flowing through distribution lines produces losses and voltage drops. A DG can supply nearby loads, but its location and capacity affect the benefit. An oversized unit can export power upstream during low demand.

## Our solution

We used MATLAB and MATPOWER to evaluate the base case, one DG and two DGs across summer and winter weekdays and weekends. Each design was checked at 96 hourly operating points. We screened locations and sizes, refined promising candidates and required bus voltages to remain between 0.95 and 1.05 p.u. We ranked feasible designs by weighted daily active energy loss. The selected designs were also checked in ETAP at the original IEEE load.

## Results from the report

| Metric | No DG | One DG | Two DGs |
|---|---:|---:|---:|
| Location | None | Bus 6 | Buses 13 and 30 |
| Capacity | 0 MW | 2.050 MW | 0.650 + 0.950 MW |
| Weighted active loss | 2.549 MWh/day | 1.047 MWh/day | 0.725 MWh/day |
| Active loss reduction vs. no DG | Baseline | 58.93% | 71.58% |
| Lowest voltage across 96 hours | 0.9131 p.u. | 0.9500 p.u. | 0.9687 p.u. |
| Under-voltage bus-hours | 859 | 0 | 0 |

## Expected impact and added value

The two-DG design reduced weighted active losses by 71.58% in the simulated scenarios. Its total capacity was 1.600 MW, compared with 2.050 MW for the single-DG design. The single-DG case exported up to 0.404 MW in winter, while the two-DG case showed no upstream export in the modeled hours.

The study provides a repeatable way to compare DG placement and sizing across changing demand. Field deployment would require actual feeder data, equipment ratings, protection studies and utility approval. Thermal loading was not evaluated because the benchmark line ratings are unspecified.

## Project materials

[Project presentation](Project_Presentation.pptx) includes the study summary and team contacts. The uploaded project folder contains MATLAB files, tables and figures.

## Source

Saudi IEEE 33 DG report package, December 2026, Table 12 (p. 36) and Table 14 (p. 38). The report cites the SERA Annual Statistical Booklet for Electricity 2024 for the hourly load shapes and the IEEE 33-bus benchmark for feeder data.

## About Us

We are the EEN 499 electrical engineering graduation project team at King Abdulaziz University, Faculty of Engineering Rabigh. Our work focuses on distributed generation placement and sizing on the IEEE 33-bus feeder under Saudi load profiles.

| Team member | Email | Phone |
|---|---|---|
| Ammar Yahya Abuhadiya | [a.yabuhadiya@gmail.com](mailto:a.yabuhadiya@gmail.com) | [+966 55 330 8010](tel:+966553308010) |
| Abdullah Faisal Alyousif | [af.alyoussif@gmail.com](mailto:af.alyoussif@gmail.com) | [+966 50 760 3127](tel:+966507603127) |
| Yaseen Hassan Aljifri | [yhmj357@gmail.com](mailto:yhmj357@gmail.com) | [+966 59 903 6041](tel:+966599036041) |
