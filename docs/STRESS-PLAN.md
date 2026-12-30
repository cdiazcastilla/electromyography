# Analysis plan: mental stress from electrodermal activity

Written on 30 December 2026, after work on the first cohort (S01–S18) and **before the recordings of the second cohort (f01–f18) were extracted from the archive**. Known about the second cohort at this point: the protocol, the published self-reports, the demographic table and the published paper of the dataset.

- **Data.** Hongn et al., [doi:10.5281/zenodo.13993658](https://doi.org/10.5281/zenodo.13993658), CC BY 4.0. Wrist recordings of healthy volunteers. The first cohort is male. The second is female except for one person, and follows a different protocol. A difference between cohorts therefore cannot be assigned to sex, protocol or setting.
- **Use.** The first cohort is for all choices. `tools/stress_eda.py DATASET test` is run once on the second, with the code of this commit.
- **People.** f13 is excluded (bad fit of the band), and f14 because its recording is split. That leaves 16.
- **Windows.** 30 s. *Task*: Stroop, mental arithmetic, opinions, subtraction. *Calm*: second half of each rest. The initial baseline is only used to personalize.
- **Primary question.** Is the mean area under the ROC curve (AUC) per person, task against calm, above 0.5 in the second cohort? The model uses electrodermal activity only, is trained on the first cohort and personalized with the baseline. Two-sided sign-flip test over people.
- **Secondary questions.**
  1. Does the fitted personalization beat plain subtraction of the baseline?
  2. Do the conformal sets reach the coverage 1 − α (α = 0.2; also 0.1 and 0.3) when calibrated on other people of the same cohort, and when the limits are carried over from the first cohort?
  3. How often is cycling mistaken for mental stress, and can the two be separated?
  4. Does movement alone explain the result?
  5. Does the score follow the self-reported stress of the person?
- **Development result.** Leave-one-person-out AUC in the first cohort: 0.72. Every combination of features and personalization that was tried gave 0.68 to 0.74, so the simplest full set was kept.
- Every result is reported, whatever its direction.
