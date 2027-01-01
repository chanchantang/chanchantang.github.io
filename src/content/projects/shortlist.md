---
title: Shortlist
order: 1
summary: "A self-hosted job-search platform with a web app and a Firefox extension. It gathers openings, tracks applications and tailors résumés with AI."
intro: "A self-hosted platform that gathers openings from many job sites, tracks applications and tailors résumés with AI. I use it every day."
role: Developer
year: Jun to Dec 2026
tools: [Python, FastAPI, SQLAlchemy, PostgreSQL, React, TypeScript, Docker, Playwright, pytest, GitHub Actions]
# The applications are from the résumé. The rest was counted and measured in the project's repository: its latest GitHub Actions run, and docs/archive/backlog-resolved.md (124, 125)
numbers:
  - { value: "400+", what: "applications tracked" }
  - { value: "5 min", what: "to check 13 sources, down from 20" }
  - { value: "6,000+", what: "automated tests" }
flow:
  - { name: Sources, items: [9 job boards, 8 applicant-tracking platforms] }
  - { name: Pipeline, items: [A cooldown for each source, Duplicates merged] }
  - { name: Backend, items: [FastAPI, PostgreSQL] }
  - { name: What you use, items: [React web app, Firefox extension] }
# The repository is private, so there is no link to the code. Once it is public, add:
# code: https://github.com/chanchantang/Shortlist
# The real app, filled with a made-up person, companies and jobs
image: { src: ./shortlist.png, alt: "Applications on a board with five columns: saved, applied, interview, offer and closed" }
details:
  - { src: ./shortlist-jobs.png, alt: "New jobs ranked against the résumé, beside the one being read, with the skills that match and the one that is missing" }
  - { src: ./shortlist-review.png, alt: "A tailored résumé checked before sending: each reworded line beside the original, with the new words highlighted" }
---

## The problem

Openings are spread over job boards and hundreds of company career pages, and the same one often shows up in several places. Each application then needs its own résumé and the same form filled in again, and somebody has to remember what was sent and when to follow up.

I built Shortlist to do all of that in one place.

## How it works

1. **Gather.** One pipeline reads every source at the same time, including the career pages of more than 220 employers. It filters openings before storing them, merges copies of the same one, and streams its progress to the page live.
2. **Rank.** A small model on my own computer compares each opening with my résumé. The page shows which skills match and which are missing.
3. **Tailor.** Claude chooses and lightly rewords lines from my profile. Code then builds the PDF and trims it to one page.
4. **Apply.** The Firefox extension fills in the form, attaches the résumé, and records the application once the site confirms it.
5. **Follow up.** Emails from recruiters move applications along the board and put interviews on a calendar.

## Decisions and trade-offs

- **The AI can reword, but not invent.** If it writes a number my own line never had, the original line goes back in. Skills I don’t have are dropped. Before sending, I see every line beside the one it came from.
- **Self-hosted, for one person.** My applications and résumés stay in a database on my own machine, and only the text Claude needs leaves it. The price is a setup with Docker and an API key, so it is not for everyone.
- **When a site says no, it stops.** In December, 37 employers’ job sites were refusing automated reading. I switched them off instead of disguising the app as a browser, and gave up some openings.
- **My preferences only break ties.** Bonuses for a matching title or place used to swamp the score. Without them, the ranking agreed better with the jobs I had saved and skipped: 0.47 instead of 0.42. Now they only decide between jobs that are almost equal.

## How I tested it

There are about 3,750 backend tests, 1,100 for the web app, 930 for the extension and 230 in a real browser. GitHub Actions runs them in five jobs on every push, one of them against a real PostgreSQL database.

Passing tests were not enough. A review in December, using the app the way a new user would, found 19 high and medium priority problems that no test had caught. All of them are fixed.

## What I would change

I would set up backups on the first day. A test run pointed at the wrong database once emptied the real one, and there was nothing to restore. Now the database tests refuse to run on anything that isn’t a test database, and a backup is made and checked every night.
