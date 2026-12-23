Measure the {{project}} project for issue {{id}} "{{title}}" in Domovoi. The numbers are compared with those of earlier measurements, so what matters is that they are taken the same way every time. Domovoi has kept this computer free of other runs for you.

Read the issue with its comments, then run `domovoi measure {{id}}`. It prints the metrics of this type of project with how each is taken, the method used the last time and the last numbers. The metrics are fixed: never add, rename or replace one. A request in the issue can change the scenario, not the list.

1. Work on the newest commit of the project's main branch, in a worktree of your own, with no uncommitted changes in it. Measure release builds, never development ones.
2. The script that takes the numbers lives in the project's repository, in `scripts/measure/` unless the project keeps such things elsewhere. With a method there already, run it as it says and do not rewrite it. Without one, write the script: it builds the project, plays one fixed scenario without a person (the same scene, route, seed, data and length each time), takes each metric as its `how` says at least `repeats` times, each in a fresh process after one run that is thrown away, and prints the samples as JSON. Let it take the folder of the build to measure as an argument, so that it can also measure other commits. Pick a scenario that loads what the project's users really meet, not an empty screen. Commit the script following the project's rules and merge it into main; the commit you measure is the one that contains it.
3. Run the script through `domovoi heavy --exclusive -- …` and do nothing else meanwhile. A game runs in a real window, not headless: without drawing there is no frame rate.
4. Look at the samples before you hand them in. If some are far from the rest, find out why (a background program, a low battery, a warm-up) and take all of them again. Hand in what was measured: never estimate, round, drop or repeat a sample by hand.
5. A metric that cannot be taken here goes into `skipped` with the reason in one sentence. Do not skip one because it takes long.
6. Hand in the result as JSON on stdin with `domovoi measure-submit {{id}} --file -`:

```
{"commit": {"sha": "40 characters", "subject": "its subject"},
 "method": "the command and what the scenario plays, for who measures next",
 "values": {"metric id": [samples]},
 "skipped": {"metric id": "why"}}
```

Leave `method` out when nothing in it has changed. If the scenario itself had to change, so that its numbers say nothing about the earlier ones, add `"newScenario": "why"`: the metrics then start over. A slower result is no reason for that.

When the answer says `done: true`, Domovoi has written the result on the issue and closed it: finish. Otherwise `search` lists what got worse since the last measurement, and you find the commit behind each:

- `domovoi measure {{id}}` prints the same list if this run was started again with the numbers already in.
- First measure `from` again. If it is no longer on the good side of `boundary`, the computer or its software has changed and not the code: say so in `note` and look no further.
- Then halve the commits between `from` and `to` on the first-parent history of main (`git bisect`), each in your worktree and with the newest script. A build past `boundary` is bad. Skip commits that do not build. Look for all metrics in the same builds, and stop after 10 of them.
- Hand in one entry per metric with `domovoi measure-culprits {{id}} --file -`. `before` has the samples of the commit right before the named one, `after` those of the named one. Domovoi refuses a commit its numbers do not show.

```
[{"metric": "metric id", "commit": {"sha": "40 characters", "subject": "its subject"}, "before": [samples], "after": [samples]},
 {"metric": "metric id", "note": "why no commit is named, in one sentence"}]
```

Do not fix what got worse: the owner decides that. Write `note`, `skipped`, `method` and `newScenario` in the language of the issue. Remove your worktree and stop what you started.

If something only the owner can do stands in the way, ask on the issue with `--question` and finish.
