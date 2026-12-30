"""Mathematical properties the geometry must have. Run: python -m pytest test"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent / "tools"))
from geometry_sci import align, distance, frechet_mean, tangent

rng = np.random.default_rng(1)


def random_spd(n, k):
    A = rng.normal(size=(n, k, 3 * k))
    return A @ np.swapaxes(A, 1, 2) / (3 * k)


C = random_spd(20, 6)
W = rng.normal(size=(6, 6)) + 2 * np.eye(6)


def test_distance_ignores_linear_mixing_and_inversion():
    d = distance(C[0], C[1])
    assert np.isclose(distance(W @ C[0] @ W.T, W @ C[1] @ W.T), d)
    assert np.isclose(distance(np.linalg.inv(C[0]), np.linalg.inv(C[1])), d)
    assert np.isclose(distance(C[1], C[0]), d) and distance(C[0], C[0]) < 1e-6


def test_mean_is_the_geometric_mean_and_is_equivariant():
    D = np.array([np.diag([1.0, 4.0]), np.diag([9.0, 1.0])])
    assert np.allclose(frechet_mean(D), np.diag([3.0, 2.0]))
    assert np.allclose(frechet_mean(W @ C @ W.T), W @ frechet_mean(C) @ W.T, atol=1e-5)


def test_tangent_length_is_the_distance_to_the_mean():
    M = frechet_mean(C)
    assert np.allclose(np.linalg.norm(tangent(C, M), axis=1), [distance(M, c) for c in C])
    assert np.allclose(tangent(C, M).mean(0), 0, atol=1e-6)


def test_alignment_removes_a_block_wide_mixing():
    both = np.concatenate([C, W @ C @ W.T])
    A = align(both, np.repeat([0, 1], 20))
    assert np.allclose(frechet_mean(A[:20]), np.eye(6), atol=1e-6)
    d = [[distance(a[i], a[j]) for i in range(5) for j in range(i)] for a in (A[:20], A[20:])]
    assert np.allclose(*d, atol=1e-6)
