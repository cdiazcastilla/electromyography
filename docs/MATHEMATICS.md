# Mathematics

What is computed, in the order the signal meets it. Code is named beside each step. The methods are established; the sources are in [SCIENCE.md](SCIENCE.md). What this project adds is their combination, the rules for refusing, and an open test on people with spinal cord injury.

## 1. When does a contraction begin? `src/emg/detector.js`

The band-limited signal *x* passes through the Teager–Kaiser operator, which weighs amplitude and frequency together:

$$\psi[n] = x[n]^2 - x[n-1]\,x[n+1]$$

For a sampled sinusoid $A\cos(\omega n)$ this is exactly $A^2\sin^2\omega$. A smoothed root of ψ is the envelope *e*. Two thresholds from the person's own rest (mean μ, spread σ) and effort decide onset and end, and the onset must hold for 80 ms. Calibration is refused if (effort − μ) / σ < 8.

## 2. Which movement was it? `tools/geometry_sci.py`

For *p* channels, one attempt $X \in \mathbb{R}^{T\times p}$ is summarised by its spatial covariance

$$C = \tfrac{1}{T}X^\top X$$

shrunk 5 % towards its diagonal. Its diagonal says how strongly each site works, the rest says which sites work **together**.

These matrices do not form a flat space: a straight-line average inflates the determinant. They form the manifold of symmetric positive-definite matrices, with the affine-invariant distance

$$\delta(A,B) = \left\lVert \log\!\left(A^{-1/2} B A^{-1/2}\right)\right\rVert_F$$

**Why this distance.** If electrodes are re-gained, or the skin mixes the sources differently, the signal becomes $XW^\top$ and every covariance becomes $WCW^\top$. For any invertible *W*,

$$\delta(WAW^\top, WBW^\top) = \delta(A,B)$$

because $A^{-1}B$ and its transformed version have the same eigenvalues. Ordinary distances do not have this property.

The **Fréchet mean** $M = \arg\min_M \sum_i \delta^2(M, C_i)$ has no closed form for more than two matrices. It is found by iterating

$$M \leftarrow M^{1/2}\exp\!\Big(\tfrac1N\sum_i \log(M^{-1/2}C_iM^{-1/2})\Big)M^{1/2}$$

Each attempt is then projected on the **tangent space** at *M*: $S_i = \log(M^{-1/2}C_iM^{-1/2})$. Its upper triangle, with off-diagonal entries scaled by √2, is a vector whose length equals δ(M, Cᵢ). With 31 channels there are 496 features and few attempts, so the classifier is linear discriminant analysis with a shrunk covariance.

## 3. Why does a decoder fail the next day? Alignment

The sleeve sits a little differently in each session. If that acts like one mixing *W* for the whole session, then moving each session's own mean $M_s$ to the identity,

$$\tilde C_i = M_s^{-1/2} C_i M_s^{-1/2}$$

removes *W* up to a rotation, **without using a single label**. That rotation is not removed, so alignment can fail. It also assumes that both sessions contain a similar mix of movements.

## 4. When should it refuse?

- **Patterns.** An answer is given only if the posterior probability of the best class passes a limit. [VALIDATION.md](VALIDATION.md) shows how accuracy and the share of attempts answered move against each other. In a new session this limit works badly: the posterior stays high even when the answer is wrong, because the classifier assumes that the new data follow the old distribution. The [paper](../paper/paper.pdf) derives this and tests a convex one-parameter correction.
- **Rhythms** (`src/emg/rhythm.js`). Commands are words over {short, long}. Any two are at least 2 edits apart in Levenshtein distance, so one missed, extra or misread squeeze can never produce another command. The test suite checks every single-edit error.

## 5. Skin conductance `src/eda/processor.js`

Conductance is modelled as sudomotor bursts *d* convolved with a biexponential response,

$$y(t) = \text{tonic} + (d * h)(t), \qquad h(t) \propto e^{-t/\tau_1} - e^{-t/\tau_2}$$

*h* is the impulse response of a second-order linear system, so *d* is recovered by the inverse filter, one sample at a time. Responses are counted, and the count *k* in a window is tested against the person's own baseline. With a Gamma posterior for the baseline rate, the count follows a negative binomial distribution. "Elevated" means a tail probability below 1 %. Uncertainty from a short baseline is therefore included, not ignored.

## What is checked

`test/test_geometry.py` checks the invariances numerically: mixing, inversion, the geometric mean of commuting matrices, tangent length against distance, and alignment of a mixed copy. It caught an error in the first matrix exponential, which had silently clipped negative eigenvalues. The filters agree with SciPy to 10⁻⁹.
