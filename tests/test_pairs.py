import unittest
from paired_audit import index, records, run


class Pairs(unittest.TestCase):
    def test_missing_data(self):
        out = run(list(records()))['contrasts']
        self.assertEqual(out['random_median']['undefined'], 2)
        self.assertEqual(out['random_median']['pairs'], 82)
        self.assertEqual(out['band_spatial']['pairs'], 84)
        self.assertEqual(out['random_spatial']['discordant'], 28)

    def test_missing_or_duplicate(self):
        rows = list(records())
        for corrupted in [rows[:-1], rows + [rows[0]]]:
            with self.assertRaises(ValueError):
                index(corrupted)

    def test_inconsistent(self):
        rows = list(records())
        rows[0]['hidden_cells'] += 1
        with self.assertRaises(ValueError):
            index(rows)

    def test_zero_imputation(self):
        rows = list(records())
        row = next(r for r in rows if r['access_absolute_error'] is None)
        row['access_absolute_error'] = 0
        with self.assertRaises(ValueError):
            index(rows)
