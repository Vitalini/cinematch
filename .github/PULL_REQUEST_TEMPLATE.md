## Summary

<!-- What this changes and why, in 1-3 sentences. Link the issue: Closes #123. -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Engine or ranking change
- [ ] Data build change
- [ ] Documentation, tests or CI only

## Test plan

<!-- The commands you ran and what you checked by hand. -->

```bash
npm run gate
```

## Engine changes only

<!-- Precision@5 and coverage before and after, from npm run eval:golden (main, --set relevance, --set mood). -->

| Set | Before | After |
|---|---|---|
| main | | |
| relevance | | |
| mood | | |

## Checklist

- [ ] `npm run gate` prints PASS.
- [ ] New behaviour has a test.
- [ ] No golden label was written after seeing the engine's picks for that request.
- [ ] No downloaded or derived data (catalog, Wikipedia text, TMDB, model weights) is committed.
- [ ] `CHANGELOG.md` has a line under "Unreleased" if users see the change.
