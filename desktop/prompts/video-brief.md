Write the brief of the video {{id}} "{{title}}" of the {{project}} project. The idea is the owner's: develop it, do not replace it with your own.

Read the video with `domovoi video {{id}}`: the idea, the instructions of this stage, the platforms and all the comments. Open every file in `stageFiles` at its path and keep to what they say: the owner put them there for this stage. If an earlier brief was sent back, the comments say what to change. Look at the project's files as far as you need to know what the video is about and what it can be made from.

The brief is Markdown, short enough to check in a minute:
1. the point of the video in one sentence, and who it is for;
2. the first two seconds: what is seen and heard, and why nobody scrolls past it;
3. the shots in order, each with its time, the picture, and the words or the text on screen;
4. what has to be in it and what must not;
5. the format: length, aspect ratio, sound, captions, the last frame with what to do next.

Save it with `domovoi video-brief {{id}} --file -` and hand it on with `domovoi video-submit {{id}}`. If you cannot write it without the owner's decision, ask with `domovoi comment {{id}} --question --file -` and finish without handing it on.

Do not shoot or edit anything and do not change the repository: this is only the brief.
