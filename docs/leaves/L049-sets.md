# L049-sets at 45fe1dd

Implemented `and` (`&`), `or` (`|`), `intersection` and `union` in `src/builtins/sets.js` using core immutable sets. Intersection keeps the smaller operand’s spelling of equal values, with the left winning ties. Union keeps the first spelling. Invalid inner sets get OPA’s operand 1 type error.

- Public L049 improved from 0/12 to **12/12 passed**. Overall **987 passed, 1,185 failed**, up from 975 passed. No regressions. Two still-failing L056 cases now reach the affixes stub.
- **277 extra cases passed, 0 failed** against OPA v1.23.0 via `opa eval --format json` and `opaRecordText`. Covered empty and nested sets, numeric text, iteration, outputs, rules, strict and non-strict operand errors, and 100 generated combinations.
- Full gate passed. ESLint had zero errors or warnings, dependency-cruiser had zero violations across 188 modules, and jscpd found 0 of 33 new lines duplicated.
- Repository tests passed 254/261 on both trees. The seven existing failures concern L012, L013, L024 and L037.
- Hidden cases remain unverified. The main risk is composition with existing parsing, type checking or evaluation behavior outside L049. No known mismatch in the four builtins.

## Public examples by leaf (passed/failed)

```text
L013 127/0   L014 159/0   L015 93/0    L016 30/0    L017 34/0    L018 32/0
L019 41/0    L020 2/0     L021 13/1    L022 2/1     L023 38/1    L024 10/11
L025 22/0    L026 28/0    L027 10/0    L028 9/0     L029 53/0    L030 13/0
L036 54/0    L037 116/28  L038 31/12   L039 0/15    L040 0/21    L041 8/25
L042 0/19    L043 30/4    L044 0/7     L045 0/19    L046 0/9     L047 0/12
L048 0/9     L049 12/0    L050 0/24    L051 0/41    L052 2/21    L053 0/16
L054 0/28    L055 2/30    L056 0/79    L057 15/25   L058 0/8     L059 0/30
L060 0/50    L061 0/27    L062 0/12    L063 0/24    L064 1/15    L065 0/2
L066 0/9     L067 0/12    L068 0/14    L069 0/12    L070 0/19    L071 0/11
L072 0/25    L073 0/9     L074 0/18    L075 0/7     L076 0/11    L077 0/2
L078 0/6     L079 0/46    L080 0/155   L081 0/24    L082 0/52    L083 0/11
L084 0/4     L085 0/25    L086 0/3     L087 0/13    L088 0/12    L089 0/9
L090 0/3     L091 0/6     L092 0/20    L093 0/12    L094 0/4     L096 0/5
```
