Make the video {{id}} "{{title}}" of the {{project}} project by its brief, or by its idea if there is no brief.

Read it with `domovoi video {{id}}`: the brief, the instructions of this stage, the platforms, the earlier versions and all the comments. Open every file in `stageFiles` at its path and keep to what they say: the owner put them there for this stage. If the owner sent a version back, do what their comments since then ask for and leave the rest as it was. "v2 0:07" in a comment is the seventh second of version 2. Find out from the project's CLAUDE.md or AGENTS.md and its files how videos are made here.

1. Shoot and edit the video. Commit the scripts it is made with if the project keeps them, never the video file itself.
2. Check the finished file before anybody sees it: look at frames from its whole length, the first two seconds most of all, and check its length, aspect ratio, sound and that the text on screen is readable and not cut off or covered by the buttons of the platforms.
3. Upload it: `domovoi video-upload {{id}} --movie PATH` (MP4 with H.264 and AAC plays everywhere). The site shows the owner the name of this file, and they give other agents tasks by it: give it a clear name of its own and leave it on this computer where the project keeps its finished videos. It can take minutes, so give the command the longest time limit you can.
4. Hand it on with `domovoi video-submit {{id}}`. If you came back to it after corrections, first say in a comment what has changed and what has not.

Do not write titles and descriptions for the platforms: that is done once the owner has accepted the video. Do not publish the video anywhere: the owner does that. If you cannot go on without the owner, ask with `domovoi comment {{id}} --question --file -` and finish without handing it on.
