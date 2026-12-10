import fs from "fs";
import express from "express";
import dotenv from "dotenv";
import { App } from "octokit";
import { createNodeMiddleware } from "@octokit/webhooks";
import parseDiff from "parse-diff";
import axios from "axios";

dotenv.config();

const app = express();
const privateKey = fs.readFileSync(process.env.GITHUB_PRIVATE_KEY_PATH, "utf8");

const githubApp = new App({
    appId: process.env.GITHUB_APP_ID,
    privateKey: privateKey,
    webhooks: { secret: process.env.GITHUB_WEBHOOK_SECRET }
});

async function handlePullRequest(event) {
    
    try{
        const payload = event.payload;
        const octokit = await githubApp.getInstallationOctokit(payload.installation.id); // we need to get the installation octokit to access the repository

        const owner = payload.repository.owner.login;
        const repo = payload.repository.name;
        const pull_number = payload.pull_request.number;
        const commit_id = payload.pull_request.head.sha;

        console.log("PR #" + pull_number + " on " + owner + "/" + repo);

        // download the diff text from GitHub
        const diffResponse = await octokit.rest.pulls.get({
            owner: owner,
            repo: repo,
            pull_number: pull_number,
            mediaType: { format: "diff" },
        });

        const rawDiff = diffResponse.data;  

        const files = parseDiff(rawDiff);

        const reviewComments = [];  // inline comments to post
        const summaries = [];       // semmaries per chunk

        for (const file of files) {
            if (file.deleted || !file.to) {
                continue; // skip deleted files
            }

            for (const chunk of file.chunks) {
                // building text with line numbers
                const addedLines = [];    // line no. where code was added
                const textLines = [];     // lines of text we send to AI

                for (const change of chunk.changes) {
                    if (change.type === "del") {
                        textLines.push("(removed): " + change.content);
                    }
                    else if (change.type === "add") {
                        textLines.push("Line " + change.ln + ": " + change.content);
                        addedLines.push(change.ln);
                    }
                    else {
                        textLines.push("Line " + change.ln2 + ": " + change.content);
                    }
                }

                const annotatedDiff = textLines.join("\n");

                // sending to the Python AI server
                const aiResponse = await axios.post(
                    process.env.PYTHON_AI_ENGINE_URL + "/review",
                    {
                    repo_id: owner + "/" + repo,
                    file_path: file.to,
                    diff_hunk: annotatedDiff,
                    }
                );
                const review = aiResponse.data;

                console.log("AI comments:", JSON.stringify(review.comments));
                console.log("Added lines:", addedLines);

                summaries.push("**" + file.to + "**\n" + review.summary);

                
                  if (Array.isArray(review.comments)) {
                    for (const item of review.comments) {
                        const startLine = Number(item.line_start);
                        const endLine = Number(item.line_end);

                        // build the comment text from the fields Python sends
                        let commentBody =
                            "**" + item.severity + " | " + item.category + "**\n\n" +
                            item.issue_description;

                        if (item.suggested_code) {
                            commentBody += "\n\n**Suggested fix:**\n```js\n" + item.suggested_code + "\n```";
                        }

                        // GitHub needs the END line of the range to be an added line
                        if (addedLines.includes(endLine)) {
                            const comment = {
                                path: file.to,
                                line: endLine,
                                side: "RIGHT",
                                body: commentBody,
                            };

                            // multi-line comment: also tell GitHub where the range starts
                            if (startLine < endLine && addedLines.includes(startLine)) {
                                comment.start_line = startLine;
                                comment.start_side = "RIGHT";
                            }

                            reviewComments.push(comment);
                        }
                    }

                }
            }
            
        }
        const reviewBody =
            "### 🤖 AI Code Review Summary\n\n" + summaries.join("\n\n");
        try {
            await octokit.rest.pulls.createReview({
                owner,
                repo,
                pull_number,
                commit_id,
                event: "COMMENT",
                body: reviewBody,
                comments: reviewComments,   // an empty list is fine
            });
            console.log("Posted review with " + reviewComments.length + " inline comment(s)");
        } catch (err) {
            // if GitHub rejects an inline comment, post only the summary
            console.error("Inline comments failed:", err.response?.data || err.message);
            await octokit.rest.pulls.createReview({
                owner,
                repo,
                pull_number,
                commit_id,
                event: "COMMENT",
                body: reviewBody,
            });
            console.log("Posted summary-only review");
        }
    }
    catch (err) {
        console.error("Error handling pull request:", err.response?.data || err.message);
    }
}

// Register the function for both events
githubApp.webhooks.on("pull_request.opened", handlePullRequest);            // when a pull request is opened
githubApp.webhooks.on("pull_request.synchronize", handlePullRequest);   // when a pull request is updated with new commits

// Connect the webhook handler to Express
app.use(
    createNodeMiddleware(githubApp.webhooks, { path: "/api/webhooks/github" }));

app.listen(process.env.PORT, function () {
  console.log("Server listening on port " + process.env.PORT);
});


/*--- a/app.js
+++ b/app.js                         // this is what rawDiff contain
@@ -10,3 +10,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
*/


/*[
  {
    "chunks": [                 //Git only splits a file into separate chunks when the changes are far enough apart
                                //more than about 6 unchanged lines between them
        {                         
        "content": "@@ -10,3 +10,4 @@",
        "changes": [
          {
            "type": "normal",   
            "normal": true,
            "ln1": 10,                                      //this is what diff parser return
            "ln2": 10,           
            "content": " const a = 1;"
          },
          {
            "type": "del",
            "del": true,
            "ln": 11,
            "content": "-const b = 2;"
          },
          {
            "type": "add",
            "add": true,
            "ln": 11,
            "content": "+const b = 3;"
          },
          {
            "type": "add",
            "add": true,
            "ln": 12,
            "content": "+const c = 4;"
          },
          {
            "type": "normal",
            "normal": true,
            "ln1": 12,
            "ln2": 13,
            "content": ""
          }
        ],
        "oldStart": 10,
        "oldLines": 3,
        "newStart": 10,
        "newLines": 4
      }
    ],
    "deletions": 1,
    "additions": 2,
    "from": "app.js",
    "to": "app.js"
  }
]*/