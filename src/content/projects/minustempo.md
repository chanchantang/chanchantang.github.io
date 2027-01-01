---
title: MinusTempo
order: 2
summary: "Volleyball video analysis from ordinary tripod footage. It finds the rallies, tracks the players and turns every touch into statistics."
intro: "Volleyball video analysis from ordinary tripod footage. Upload a match, and it finds the rallies, tracks the players and turns every touch into statistics you can watch."
role: Developer
year: Nov to Dec 2026
tools: [Python, FastAPI, PostgreSQL, React, TypeScript, Next.js 16, Docker, Playwright, pytest, GitHub Actions]
# Counted and measured in the project's repository: its tests, and docs/performance
numbers:
  - { value: "700+", what: "automated tests" }
  - { value: "0.25 s", what: "to reopen a season, down from 6 s" }
  - { value: "31", what: "queries for a season, down from 601" }
flow:
  - { name: Web app, items: [Next.js 16, React and TypeScript] }
  - { name: API, items: [FastAPI, Jobs queued in Redis] }
  - { name: Workers, items: ["ffmpeg for video", "Vision models for players and ball"] }
  - { name: Storage, items: [PostgreSQL, Video files] }
# The repository is private, so there is no link to the code. Once it is public, add:
# code: https://github.com/chanchantang/minustempo
# The real app, filled with made-up teams and matches
image: { src: ./minustempo.png, alt: "A match report: the score of each set point by point, and how the points were won" }
details:
  - { src: ./minustempo-scouting.png, alt: "A scouting report on an opponent: who to cover, whose serve to expect and where to attack" }
  - { src: ./minustempo-stats.png, alt: "Match statistics for both teams, and a map of where the attacks came from" }
---

## The problem

Filming a volleyball match is easy. Getting something useful out of the video is not: much of it is waiting between rallies, and the statistics only exist once somebody has tagged every touch.

The tools I compared wanted a camera raised to about 3 metres, or in a set place beside the court. I wanted mine to work with a phone on an ordinary tripod.

## How it works

1. **Upload.** The video is converted to a steady frame rate, and the camera’s position and picture quality are checked.
2. **Rallies.** The app finds them from how the players move, who is on court, and the ball when it can be seen. You review them before they count.
3. **Players.** Each one is tracked through a rally, then grouped across the match, so you only name them once.
4. **Touches.** You tag them in a timeline with short keyboard codes, or live at the court from a phone.
5. **Statistics.** You get match, season, rotation and scouting reports. Every number plays the exact moments behind it.

## Decisions and trade-offs

- **A rebuild, not a repair.** The first version worked everything out from the path of the ball. At tripod height the ball keeps leaving the picture, so rallies, touches and statistics all failed together. In the new version a missing ball makes a result weaker instead of deleting it.
- **No listening for whistles.** Gyms have music and several courts, and some matches have no referee. The price is that the end of a rally is harder to place, so it is quick to correct by hand.
- **Taps are saved on the phone first.** Live tagging keeps working when the connection drops, and sends everything in order afterwards.
- **Results are kept in memory, not in a new table.** Opening a season of 120 matches again takes 0.25 seconds instead of 6, with no change to the database. The first visit after a restart still takes the full 6.
- **Only models with permissive licences.** I replaced the first version’s vision models, whose licence would have made me publish the code of a hosted version, or pay.

## How I tested it

There are 525 backend tests, 72 unit tests and 118 browser tests, and GitHub Actions runs them on every change. One group fails if any statistic changes by accident. Another fails if a page starts to need more database queries than before.

I measured speed on made-up clubs of 10, 40 and 120 matches, comparing the old and new versions side by side.

## What I would change

I would build the way to measure accuracy first. I tuned the first version by eye, with no labelled matches to check it against. The new version can score itself against matches labelled by hand, and recording enough of those is the next step.
