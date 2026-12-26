// ============================================================
// LeetCode-style problem bank for /grind
// ============================================================
// Tap-to-reveal interview practice. Lightweight by design: hand
// curated seed + finance-flavored set, room to grow.
// ============================================================

import { seedProblems } from "./seed";
import { financeProblems } from "./finance";
import { financeBatch20260808 } from "./finance-2026-08-08-b1";
import { financeBatch20260809 } from "./finance-2026-08-09-b1";
import { financeBatch20260810 } from "./finance-2026-08-10-b1";
import { financeBatch20260811 } from "./finance-2026-08-11-b1";
import { financeBatch20260812 } from "./finance-2026-08-12-b1";
import { financeBatch20260813 } from "./finance-2026-08-13-b1";
import { financeBatch20260814 } from "./finance-2026-08-14-b1";
import { financeBatch20260815 } from "./finance-2026-08-15-b1";
import { financeBatch20260816 } from "./finance-2026-08-16-b1";
import { financeBatch20260817 } from "./finance-2026-08-17-b1";
import { financeBatch20260818 } from "./finance-2026-08-18-b1";
import { financeBatch20260819 } from "./finance-2026-08-19-b1";
import { financeBatch20260820 } from "./finance-2026-08-20-b1";
import { financeBatch20260821 } from "./finance-2026-08-21-b1";
import { financeBatch20260822 } from "./finance-2026-08-22-b1";
import { financeBatch20260823 } from "./finance-2026-08-23-b1";
import { financeBatch20260824 } from "./finance-2026-08-24-b1";
import { financeBatch20260825 } from "./finance-2026-08-25-b1";
import { financeBatch20260826 } from "./finance-2026-08-26-b1";
import { financeBatch20260827 } from "./finance-2026-08-27-b1";
import { financeBatch20260828 } from "./finance-2026-08-28-b1";
import { financeBatch20260829 } from "./finance-2026-08-29-b1";
import { financeBatch20260830 } from "./finance-2026-08-30-b1";
import { financeBatch20260831 } from "./finance-2026-08-31-b1";
import { financeBatch20260901 } from "./finance-2026-09-01-b1";
import { financeBatch20260902 } from "./finance-2026-09-02-b1";
import { financeBatch20260903 } from "./finance-2026-09-03-b1";
import { financeBatch20260904 } from "./finance-2026-09-04-b1";
import { financeBatch20260905 } from "./finance-2026-09-05-b1";
import { financeBatch20260906 } from "./finance-2026-09-06-b1";
import { financeBatch20260907 } from "./finance-2026-09-07-b1";
import { financeBatch20260908 } from "./finance-2026-09-08-b1";
import { financeBatch20260909 } from "./finance-2026-09-09-b1";
import { financeBatch20260910 } from "./finance-2026-09-10-b1";
import { financeBatch20260911 } from "./finance-2026-09-11-b1";
import { financeBatch20260912 } from "./finance-2026-09-12-b1";
import { financeBatch20260913 } from "./finance-2026-09-13-b1";
import { financeBatch20260914 } from "./finance-2026-09-14-b1";
import { financeBatch20260915 } from "./finance-2026-09-15-b1";
import { financeBatch20260916 } from "./finance-2026-09-16-b1";
import { financeBatch20260917 } from "./finance-2026-09-17-b1";
import { financeBatch20260918 } from "./finance-2026-09-18-b1";
import { financeBatch20260919 } from "./finance-2026-09-19-b1";
import { financeBatch20260920 } from "./finance-2026-09-20-b1";
import { financeBatch20260921 } from "./finance-2026-09-21-b1";
import { financeBatch20260922 } from "./finance-2026-09-22-b1";
import { financeBatch20260923 } from "./finance-2026-09-23-b1";
import { financeBatch20260924 } from "./finance-2026-09-24-b1";
import { financeBatch20260925 } from "./finance-2026-09-25-b1";
import { financeBatch20260926 } from "./finance-2026-09-26-b1";
import { financeBatch20260927 } from "./finance-2026-09-27-b1";
import { financeBatch20260928 } from "./finance-2026-09-28-b1";
import { financeBatch20260929 } from "./finance-2026-09-29-b1";
import { financeBatch20260930 } from "./finance-2026-09-30-b1";
import { financeBatch20261001 } from "./finance-2026-10-01-b1";
import { financeBatch20261002 } from "./finance-2026-10-02-b1";
import { financeBatch20261003 } from "./finance-2026-10-03-b1";
import { financeBatch20261004 } from "./finance-2026-10-04-b1";
import { financeBatch20261005 } from "./finance-2026-10-05-b1";
import { financeBatch20261006 } from "./finance-2026-10-06-b1";
import { financeBatch20261007 } from "./finance-2026-10-07-b1";
import { financeBatch20261008 } from "./finance-2026-10-08-b1";
import { financeBatch20261009 } from "./finance-2026-10-09-b1";
import { financeBatch20261010 } from "./finance-2026-10-10-b1";
import { financeBatch20261011 } from "./finance-2026-10-11-b1";
import { financeBatch20261012 } from "./finance-2026-10-12-b1";
import { financeBatch20261013 } from "./finance-2026-10-13-b1";
import { financeBatch20261014 } from "./finance-2026-10-14-b1";
import { financeBatch20261015 } from "./finance-2026-10-15-b1";
import { financeBatch20261016 } from "./finance-2026-10-16-b1";
import { financeBatch20261017 } from "./finance-2026-10-17-b1";
import { financeBatch20261018 } from "./finance-2026-10-18-b1";
import { financeBatch20261019 } from "./finance-2026-10-19-b1";
import { financeBatch20261020 } from "./finance-2026-10-20-b1";
import { financeBatch20261021 } from "./finance-2026-10-21-b1";
import { financeBatch20261022 } from "./finance-2026-10-22-b1";
import { financeBatch20261023 } from "./finance-2026-10-23-b1";
import { financeBatch20261024 } from "./finance-2026-10-24-b1";
import { financeBatch20261025 } from "./finance-2026-10-25-b1";
import { financeBatch20261026 } from "./finance-2026-10-26-b1";
import { financeBatch20261027 } from "./finance-2026-10-27-b1";
import { financeBatch20261028 } from "./finance-2026-10-28-b1";
import { financeBatch20261029 } from "./finance-2026-10-29-b1";
import { financeBatch20261030 } from "./finance-2026-10-30-b1";
import { financeBatch20261031 } from "./finance-2026-10-31-b1";
import { financeBatch20261101 } from "./finance-2026-11-01-b1";
import { financeBatch20261102 } from "./finance-2026-11-02-b1";
import { financeBatch20261103 } from "./finance-2026-11-03-b1";
import { financeBatch20261104 } from "./finance-2026-11-04-b1";
import { financeBatch20261105 } from "./finance-2026-11-05-b1";
import { financeBatch20261106 } from "./finance-2026-11-06-b1";
import { financeBatch20261107 } from "./finance-2026-11-07-b1";
import { financeBatch20261108 } from "./finance-2026-11-08-b1";
import { financeBatch20261109 } from "./finance-2026-11-09-b1";
import { financeBatch20261110 } from "./finance-2026-11-10-b1";
import { financeBatch20261111 } from "./finance-2026-11-11-b1";
import { financeBatch20261112 } from "./finance-2026-11-12-b1";
import { financeBatch20261113 } from "./finance-2026-11-13-b1";
import { financeBatch20261114 } from "./finance-2026-11-14-b1";
import { financeBatch20261115 } from "./finance-2026-11-15-b1";
import { financeBatch20261116 } from "./finance-2026-11-16-b1";
import { financeBatch20261117 } from "./finance-2026-11-17-b1";
import { financeBatch20261118 } from "./finance-2026-11-18-b1";
import { financeBatch20261119 } from "./finance-2026-11-19-b1";
import { financeBatch20261120 } from "./finance-2026-11-20-b1";
import { financeBatch20261121 } from "./finance-2026-11-21-b1";
import { financeBatch20261122 } from "./finance-2026-11-22-b1";
import { financeBatch20261123 } from "./finance-2026-11-23-b1";
import { financeBatch20261124 } from "./finance-2026-11-24-b1";
import { financeBatch20261125 } from "./finance-2026-11-25-b1";
import { financeBatch20261126 } from "./finance-2026-11-26-b1";
import { financeBatch20261127 } from "./finance-2026-11-27-b1";
import { financeBatch20261128 } from "./finance-2026-11-28-b1";
import { financeBatch20261129 } from "./finance-2026-11-29-b1";
import { financeBatch20261130 } from "./finance-2026-11-30-b1";
import { financeBatch20261201 } from "./finance-2026-12-01-b1";
import { financeBatch20261202 } from "./finance-2026-12-02-b1";
import { financeBatch20261203 } from "./finance-2026-12-03-b1";
import { financeBatch20261204 } from "./finance-2026-12-04-b1";
import { financeBatch20261205 } from "./finance-2026-12-05-b1";
import { financeBatch20261206 } from "./finance-2026-12-06-b1";
import { financeBatch20261208 } from "./finance-2026-12-08-b1";
import { financeBatch20261209 } from "./finance-2026-12-09-b1";
import { financeBatch20261210 } from "./finance-2026-12-10-b1";
import { financeBatch20261211 } from "./finance-2026-12-11-b1";
import { financeBatch20261212 } from "./finance-2026-12-12-b1";
import { financeBatch20261213 } from "./finance-2026-12-13-b1";
import { financeBatch20261214 } from "./finance-2026-12-14-b1";
import { financeBatch20261215 } from "./finance-2026-12-15-b1";
import { financeBatch20261216 } from "./finance-2026-12-16-b1";
import { financeBatch20261217 } from "./finance-2026-12-17-b1";
import { financeBatch20261218 } from "./finance-2026-12-18-b1";
import { financeBatch20261219 } from "./finance-2026-12-19-b1";
import { financeBatch20261220 } from "./finance-2026-12-20-b1";
import { financeBatch20261221 } from "./finance-2026-12-21-b1";
import { financeBatch20261222 } from "./finance-2026-12-22-b1";
import { financeBatch20261223 } from "./finance-2026-12-23-b1";
import { financeBatch20261224 } from "./finance-2026-12-24-b1";
import { financeBatch20261225 } from "./finance-2026-12-25-b1";
import { financeBatch20261226 } from "./finance-2026-12-26-b1";

export type Difficulty = "easy" | "medium" | "hard";

export type LeetCodeProblem = {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  problem: string;
  examples: Array<{ input: string; output: string; explanation?: string }>;
  constraints?: string[];
  approach: string;
  code: string;
  language: "python" | "cpp" | "typescript";
  complexity: { time: string; space: string };
  leetcodeNumber?: number;
};

export const leetcodeProblems: LeetCodeProblem[] = [
  ...seedProblems,
  ...financeProblems,
  ...financeBatch20260808,
  ...financeBatch20260809,
  ...financeBatch20260810,
  ...financeBatch20260811,
  ...financeBatch20260812,
  ...financeBatch20260813,
  ...financeBatch20260814,
  ...financeBatch20260815,
  ...financeBatch20260816,
  ...financeBatch20260817,
  ...financeBatch20260818,
  ...financeBatch20260819,
  ...financeBatch20260820,
  ...financeBatch20260821,
  ...financeBatch20260822,
  ...financeBatch20260823,
  ...financeBatch20260824,
  ...financeBatch20260825,
  ...financeBatch20260826,
  ...financeBatch20260827,
  ...financeBatch20260828,
  ...financeBatch20260829,
  ...financeBatch20260830,
  ...financeBatch20260831,
  ...financeBatch20260901,
  ...financeBatch20260902,
  ...financeBatch20260903,
  ...financeBatch20260904,
  ...financeBatch20260905,
  ...financeBatch20260906,
  ...financeBatch20260907,
  ...financeBatch20260908,
  ...financeBatch20260909,
  ...financeBatch20260910,
  ...financeBatch20260911,
  ...financeBatch20260912,
  ...financeBatch20260913,
  ...financeBatch20260914,
  ...financeBatch20260915,
  ...financeBatch20260916,
  ...financeBatch20260917,
  ...financeBatch20260918,
  ...financeBatch20260919,
  ...financeBatch20260920,
  ...financeBatch20260921,
  ...financeBatch20260922,
  ...financeBatch20260923,
  ...financeBatch20260924,
  ...financeBatch20260925,
  ...financeBatch20260926,
  ...financeBatch20260927,
  ...financeBatch20260928,
  ...financeBatch20260929,
  ...financeBatch20260930,
  ...financeBatch20261001,
  ...financeBatch20261002,
  ...financeBatch20261003,
  ...financeBatch20261004,
  ...financeBatch20261005,
  ...financeBatch20261006,
  ...financeBatch20261007,
  ...financeBatch20261008,
  ...financeBatch20261009,
  ...financeBatch20261010,
  ...financeBatch20261011,
  ...financeBatch20261012,
  ...financeBatch20261013,
  ...financeBatch20261014,
  ...financeBatch20261015,
  ...financeBatch20261016,
  ...financeBatch20261017,
  ...financeBatch20261018,
  ...financeBatch20261019,
  ...financeBatch20261020,
  ...financeBatch20261021,
  ...financeBatch20261022,
  ...financeBatch20261023,
  ...financeBatch20261024,
  ...financeBatch20261025,
  ...financeBatch20261026,
  ...financeBatch20261027,
  ...financeBatch20261028,
  ...financeBatch20261029,
  ...financeBatch20261030,
  ...financeBatch20261031,
  ...financeBatch20261101,
  ...financeBatch20261102,
  ...financeBatch20261103,
  ...financeBatch20261104,
  ...financeBatch20261105,
  ...financeBatch20261106,
  ...financeBatch20261107,
  ...financeBatch20261108,
  ...financeBatch20261109,
  ...financeBatch20261110,
  ...financeBatch20261111,
  ...financeBatch20261112,
  ...financeBatch20261113,
  ...financeBatch20261114,
  ...financeBatch20261115,
  ...financeBatch20261116,
  ...financeBatch20261117,
  ...financeBatch20261118,
  ...financeBatch20261119,
  ...financeBatch20261120,
  ...financeBatch20261121,
  ...financeBatch20261122,
  ...financeBatch20261123,
  ...financeBatch20261124,
  ...financeBatch20261125,
  ...financeBatch20261126,
  ...financeBatch20261127,
  ...financeBatch20261128,
  ...financeBatch20261129,
  ...financeBatch20261130,
  ...financeBatch20261201,
  ...financeBatch20261202,
  ...financeBatch20261203,
  ...financeBatch20261204,
  ...financeBatch20261205,
  ...financeBatch20261206,
  ...financeBatch20261208,
  ...financeBatch20261209,
  ...financeBatch20261210,
  ...financeBatch20261211,
  ...financeBatch20261212,
  ...financeBatch20261213,
  ...financeBatch20261214,
  ...financeBatch20261215,
  ...financeBatch20261216,
  ...financeBatch20261217,
  ...financeBatch20261218,
  ...financeBatch20261219,
  ...financeBatch20261220,
  ...financeBatch20261221,
  ...financeBatch20261222,
  ...financeBatch20261223,
  ...financeBatch20261224,
  ...financeBatch20261225,
  ...financeBatch20261226,
];
