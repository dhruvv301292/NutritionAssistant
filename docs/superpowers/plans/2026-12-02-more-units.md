# More Units — Implementation Plan

**Spec:** `docs/superpowers/specs/2026-12-02-more-units-design.md`

## Review Focus
1. `oz` on a liquid = fl oz (29.5735 ml); on a solid = weight (28.3495 g).
2. Volume units on solids and kg/lb on liquids stay ErrUnitMismatch.
3. App `toBasis` and Go `ToBasis` agree for every unit.

### Task 1: Go `ToBasis` units — table test incl. 20 oz drink = 591.47 ml; commit.
### Task 2: AI schema enums (parse + label) widened, descriptions updated; live check; commit.
### Task 3: App `toBasis` mirror + `amountChipText` "20 oz · 591 ml"; tests; commit.
