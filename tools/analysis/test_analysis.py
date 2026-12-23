"""Known answers. Run: python -m unittest (from this folder)."""

import unittest

import numpy as np

import cutoff
import invert


class Inversion(unittest.TestCase):
    grid = invert.Grid((-50, 0, 0), (20, 20, 20), (5, 5, 4))

    def rays(self):
        points, az, ze = [], [], []
        # Three sides: from one point alone the depth of a cavity cannot be known.
        for x, y, middle in ((0, -60, 0), (-120, 50, 90), (120, 50, -90)):
            for a in np.linspace(-35, 35, 15):
                for z in np.linspace(45, 85, 11):
                    points.append((x, y, -5))
                    az.append(middle + a)
                    ze.append(z)
        return np.array(points, float), invert.directions(np.array(az), np.array(ze))

    def test_lengths(self):
        one = invert.lengths(self.grid, np.array([[0.0, -10, 10]]), np.array([[0.0, 1, 0]]))
        self.assertAlmostEqual(one.sum(), 100)
        self.assertEqual(np.count_nonzero(one > 1e-6), 5)
        inside = invert.lengths(self.grid, np.array([[0.0, 50, 10]]), np.array([[0.0, 1, 0]]))
        self.assertAlmostEqual(inside.sum(), 50)

    def test_cavity(self):
        points, d = self.rays()
        c = self.grid.centres()
        cavity = int(np.argmin(((c - [0, 50, 30]) ** 2).sum(-1)))
        truth = np.full(len(c), 2.4)
        truth[cavity] = 1.0
        x = 100 * invert.lengths(self.grid, points, d) @ truth
        sigma = np.maximum(0.02 * x, 50)
        noise = np.random.default_rng(1).normal(size=len(x))
        r = invert.invert(self.grid, points, d, x + sigma * noise, sigma, 2.4, 0.4, 15)
        self.assertEqual(int(np.argmin(r.mean)), cavity)
        self.assertLess(r.mean[cavity], 2.4 - 3 * r.sigma[cavity])
        # The declared uncertainty is the real one: errors in units of sigma have a spread near 1.
        pull = np.sqrt(np.mean(((r.mean - truth) / r.sigma) ** 2))
        self.assertTrue(0.7 < pull < 1.3, pull)

    def test_refuses_what_is_not_a_measurement(self):
        line = np.array([[0.0, -10, 10]]), np.array([[0.0, 1, 0]])

        def run(opacity=100.0, sigma=1.0, spread=0.4, correlation=15.0):
            return invert.invert(
                self.grid, *line, np.array([opacity]), np.array([sigma]), 2.4, spread, correlation
            )

        run()
        for bad in (
            {"opacity": np.nan},
            {"opacity": np.inf},
            {"sigma": np.nan},
            {"sigma": 0.0},
            {"spread": 0.0},
            {"correlation": 0.0},
        ):
            with self.assertRaises(ValueError, msg=str(bad)):
                run(**bad)
        with self.assertRaises(ValueError):
            none = np.empty((0, 3))
            invert.invert(self.grid, none, none, np.array([]), np.array([]), 2.4, 0.4, 15)

    def test_without_lines_it_is_the_prior(self):
        up = np.array([[500.0, 0, 0]]), np.array([[0.0, 0, 1]])
        r = invert.invert(self.grid, *up, np.array([0.0]), np.array([1.0]), 2.4, 0.4, 15)
        self.assertTrue(np.allclose(r.mean, 2.4))
        self.assertTrue(np.allclose(r.resolution, 0))


class Cutoff(unittest.TestCase):
    def test_field_has_no_divergence_and_the_known_strength(self):
        g, h = cutoff.coefficients(2020)
        q = np.array([7000.0, 1000, 2000])
        div = sum(
            (cutoff.field((q + e)[:, None], g, h) - cutoff.field((q - e)[:, None], g, h))[i, 0] / 2
            for i, e in enumerate(np.eye(3))
        )
        self.assertLess(abs(div) * 7000, 1e-9)
        quito, _ = cutoff.start(-0.2, -78.5, 2.8)
        self.assertAlmostEqual(np.linalg.norm(cutoff.field(quito[:, None], g, h)) * 1e6, 28.7, 0)

    def test_huancayo_1980(self):
        # 12.92 to 12.95 GV are quoted for 1980; the original table is not confirmed (OPEN-DATA.md).
        self.assertAlmostEqual(cutoff.cutoff(-12.05, -75.33, 1980, 0.1)["effective"], 12.95, delta=0.1)


if __name__ == "__main__":
    unittest.main()
