# Scientific basis and limits

Article details were checked in PubMed. Links go to the DOI.

## Design decisions and their evidence

| Decision | Basis |
| --- | --- |
| Look for residual EMG before considering brain-computer interfaces | Decision tree for near-locked-in users [1]; EMG switch with near-imperceptible eyebrow contractions, about 87 % accuracy in 19 **healthy** volunteers [2] |
| 20 Hz high-pass, 12 dB/octave | Recommended for general surface EMG use [3] |
| Teager-Kaiser energy before thresholding | Reduced onset error in reference signals from 98 to 13 ms [4]; original method [5] |
| Threshold from resting mean and SD, with a minimum duration | Comparison of 27 onset methods [6] |
| Median frequency as a fatigue indicator | Review [7] |
| Electrode type and placement for any future recording | SENIAM recommendations [8] |
| Skin conductance in µS; minimum response 0.05 µS | EDA publication recommendations [9]; convention as stated in [10] |
| Reject EDA outside 0.05–60 µS, faster than ±10 µS/s, or within 5 s of either | Quality rules, 92 % agreement with experts [10]. Their temperature rule is not implemented, and here the 5 s apply after a fault, not before it, because the system runs live |
| Biexponential response shape and deconvolution | [11], [12] |
| Motor-unit pool simulator | Recruitment and rate-coding model [13], simplified as described in `src/sim/emg.js` |

Values without a reference are engineering choices: click and hold durations, the 300 ms gaze settling time, the 5-slot rhythm, the 1 % arousal criterion and the SAR 500 limit. They need testing with users.

## Why missing EDA must never mean "calm"

This is the most important clinical point for this project, because the intended users are the people in whom EDA may fail:

- **Spinal cord injury.** In a study of 29 patients, the sympathetic skin response was absent below the lesion in complete injury at any level, and the palmar response to median nerve stimulation was absent when the lesion was above T6 [14]. One later case report describes a response reappearing below a complete T9 lesion [15].
- **ALS.** Findings conflict. One case-control study of 35 patients found abnormal responses in 48.6 %, and no response in the upper limbs in 17.1 % [16]. An earlier study of 31 patients could elicit palmar responses in all of them [17].

The sympathetic skin response measures the same sweat-gland pathway with a different technique, so applying it to skin conductance is a reasonable inference, not a direct finding.

Consequences in the code: calibration decides whether EDA carries information for this person. If not, the state is `unavailable`; small transfers still work and large ones ask for a second person. Tests with `SAFETY` and `EQUITY` in their names enforce this.

## What EDA cannot do

- **It cannot detect coercion.** It reflects sympathetic arousal, which also rises with pain, heat, effort or excitement. A frightened person may show nothing. That is why the prototype also offers a deliberate signal, the long squeeze.
- **It is not proof of life by itself.** The presence check uses EMG and a random rhythm.
- **It is not a fatigue measure here.** Fatigue is estimated from EMG, and only for the muscle being used.
- **Models may not transfer between people.** A systematic review found weak labelling, low statistical power and poor generalisation in wearable stress detection [18]. Hence a personal baseline and no pretrained classifier.

## Known limits of this prototype

- The simulator omits muscle-to-muscle crosstalk, electrode shift, fasciculations, spasticity patterns and medication effects.
- The EDA arousal level is a model setting with no measured link to stress. Movement artefacts shaped like a slow skin response would be counted as responses. Temperature and humidity are not modelled.
- Baselines are fixed for a session; real ones drift.
- Two contractions in rhythm may be too demanding for some users. The rhythm, timings and number of attempts must be adjustable per person.
- A coercer who knows the system can demand a short squeeze or forbid the long one. Publishing the signal weakens it, so a deployed version should let each person choose their own.
- A hold can harm: a delayed payment for rent or medicine matters. The review process needs a human and a time limit.
- The browser demo keeps the bank log in the same page for teaching purposes. In a real system that record must never reach the customer's device.

## References

1. Kennedy & Adams 2003, *IEEE Trans Neural Syst Rehabil Eng*. [10.1109/TNSRE.2003.814420](https://doi.org/10.1109/TNSRE.2003.814420)
2. Garcia-Conde & James 2016, *IEEE EMBC*. [10.1109/EMBC.2016.7591035](https://doi.org/10.1109/EMBC.2016.7591035)
3. De Luca et al. 2010, *J Biomech*. [10.1016/j.jbiomech.2010.01.027](https://doi.org/10.1016/j.jbiomech.2010.01.027)
4. Solnik et al. 2010, *Eur J Appl Physiol*. [10.1007/s00421-010-1521-8](https://doi.org/10.1007/s00421-010-1521-8)
5. Li, Zhou & Aruin 2007, *Ann Biomed Eng*. [10.1007/s10439-007-9320-z](https://doi.org/10.1007/s10439-007-9320-z)
6. Hodges & Bui 1996, *Electroencephalogr Clin Neurophysiol*. [10.1016/s0013-4694(96)95190-5](https://doi.org/10.1016/s0013-4694%2896%2995190-5)
7. Cifrek et al. 2009, *Clin Biomech*. [10.1016/j.clinbiomech.2009.01.010](https://doi.org/10.1016/j.clinbiomech.2009.01.010)
8. Hermens et al. 2000, *J Electromyogr Kinesiol*. [10.1016/s1050-6411(00)00027-4](https://doi.org/10.1016/s1050-6411%2800%2900027-4)
9. Boucsein et al. 2012, *Psychophysiology*. [10.1111/j.1469-8986.2012.01384.x](https://doi.org/10.1111/j.1469-8986.2012.01384.x)
10. Kleckner et al. 2018, *IEEE Trans Biomed Eng*. [10.1109/TBME.2017.2758643](https://doi.org/10.1109/TBME.2017.2758643)
11. Benedek & Kaernbach 2010, *J Neurosci Methods*. [10.1016/j.jneumeth.2010.04.028](https://doi.org/10.1016/j.jneumeth.2010.04.028)
12. Greco et al. 2016, *IEEE Trans Biomed Eng*. [10.1109/TBME.2015.2474131](https://doi.org/10.1109/TBME.2015.2474131)
13. Fuglevand, Winter & Patla 1993, *J Neurophysiol*. [10.1152/jn.1993.70.6.2470](https://doi.org/10.1152/jn.1993.70.6.2470)
14. Cariga et al. 2002, *J Neurol Neurosurg Psychiatry*. [10.1136/jnnp.72.3.356](https://doi.org/10.1136/jnnp.72.3.356)
15. Kumru et al. 2014, *Auton Neurosci*. [10.1016/j.autneu.2013.11.003](https://doi.org/10.1016/j.autneu.2013.11.003)
16. Hasan et al. 2024, *Acta Med Acad*. [10.5644/ama2006-124.440](https://doi.org/10.5644/ama2006-124.440)
17. Miscio & Pisano 1998, *Acta Neurol Scand*. [10.1111/j.1600-0404.1998.tb07308.x](https://doi.org/10.1111/j.1600-0404.1998.tb07308.x)
18. Vos et al. 2023, *Int J Med Inform*. [10.1016/j.ijmedinf.2023.105026](https://doi.org/10.1016/j.ijmedinf.2023.105026)

Toolboxes used for comparison: NeuroKit2, Makowski et al. 2021, [10.3758/s13428-020-01516-y](https://doi.org/10.3758/s13428-020-01516-y); BioSPPy; SciPy.
