---
description: Revue adversariale du diff courant par des agents de revue
argument-hint: "[périmètre ou focus]"
---
Review ${@:-the uncommitted changes in this repository (staged and unstaged)}.

Start review agents in parallel, one per dimension: correctness, security, edge cases and error handling, and tests. Give each a complete brief with the exact scope, because they see nothing of this conversation.

Then verify every finding yourself: read the code, or reproduce it. Report the confirmed findings most severe first, each with its location and failure scenario, and list separately the ones you dismissed with the reason. Do not change any file.
