import unittest
import numpy as np
from speaker import Profile, suppress_echo


class LabTests(unittest.TestCase):
    def test_consent_and_delete(self):
        profile = Profile.__new__(Profile)
        profile.vector = None
        profile.embed = lambda x: np.asarray(x, dtype=float)
        clips = [[1, 0]] * 3
        with self.assertRaises(ValueError):
            profile.enroll(clips)
        with self.assertRaises(ValueError):
            profile.enroll(clips[:2], consent=True)
        profile.enroll(clips, consent=True)
        self.assertEqual(profile.score([1, 0]), 1)
        self.assertEqual(profile.score([0, 1]), 0)
        previous = profile.vector
        profile.delete()
        self.assertTrue(np.all(previous == 0))
        self.assertIsNone(profile.score([1, 0]))

    def test_echo_preserves_unrelated_speech(self):
        rng = np.random.default_rng(4)
        owner, media = rng.standard_normal((2, 16000)).astype(np.float32)
        echo = np.pad(media, (690, 0))[:16000] * .5
        self.assertLess(np.std(suppress_echo(echo, media)), 1e-5)
        self.assertLess(np.std(suppress_echo(echo + owner, media) - owner), .03)
        np.testing.assert_array_equal(suppress_echo(owner, media), owner)
        np.testing.assert_array_equal(suppress_echo(owner, np.zeros_like(media)), owner)


if __name__ == "__main__":
    unittest.main()
