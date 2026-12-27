# Role handoff

Another app that helps someone apply for jobs, such as an application tracker or a placement portal, can hand Stepwise one role. Stepwise turns it into up to two climbs:

1. **Gaps for the role:** one step for each skill the role asks for that the candidate's record doesn't show yet, required skills first, then preferred ones. Made when at least one skill isn't evidenced.
2. **The interview round:** a recruiter, behavioral or technical climb in the Interview Room, graded against the role and the candidate's verified facts. Made when the package names a stage.

Nothing is planned by a model at handoff time. Each step's exercise is made when the learner opens it, with whatever model their Stepwise uses: their own ChatGPT sign-in or API key when they run `npx getstepwise`.

## Keeping candidate data on the candidate's computer

- The package travels in the link's fragment (`#prep=...`). Browsers never send the fragment to a server, so opening the link sends the package nowhere.
- Packages are **local only** by default. The hosted site refuses them and tells the learner to open the link in Stepwise on their own computer. Set `"localOnly": false` only if the sender is fine with the hosted site.
- Climbs made from a package carry the role and facts as private grounding, so they can't be published to the shared climbs.
- The learner confirms in a window that lists what will be added before anything is added.

## Three ways in

**A link.** The sending app adds a "Prep in Stepwise" button that opens:

```
http://127.0.0.1:5199/#prep=<base64url of the JSON package>
```

5199 is the local app's default port. Encode the UTF-8 JSON as base64url (`-` and `_`, no padding). Keep the encoded package under 60,000 characters.

**A file.** Save the package as JSON and run:

```bash
npx getstepwise prep role.json      # or read stdin: ... | npx getstepwise prep -
```

This starts the local app (if needed on the next free port) and opens the package.

**MCP.** Agents call the `build_role_prep` tool on the Stepwise MCP server. It checks the package the same way and returns the import JSON and the same `#prep=` fragment.

## The package (version 1)

```json
{
  "v": 1,
  "source": "Placement portal",
  "role": {
    "title": "Controls Engineer",
    "company": "Northwind Systems",
    "summary": "Role summary or posting text (up to 6,000 characters).",
    "brief": "A short note about the company (up to 3,000 characters)."
  },
  "skills": [
    { "name": "PLC programming", "required": true, "evidenced": true },
    { "name": "Ladder logic", "required": true, "evidenced": false },
    { "name": "SCADA", "required": false, "evidenced": false }
  ],
  "facts": [
    "Wired and tested 12 conveyor stations during a 2025 internship."
  ],
  "interview": { "stage": "recruiter" },
  "localOnly": true
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `v` | yes | Always `1`. |
| `role.title` | yes | The role being applied for, up to 200 characters. |
| `role.company` | no | Up to 120 characters. |
| `role.summary` | no | Role summary or posting text, up to 6,000 characters. |
| `role.brief` | no | A note about the company, up to 3,000 characters. |
| `skills[]` | no | Up to 40, names unique (ignoring case), up to 120 characters each. Every skill sets both `required` and `evidenced` to `true` or `false`. |
| `facts[]` | no | Up to 60 of the candidate's verified facts, 500 characters each. Interview grading treats only these as claims about the candidate. |
| `interview.stage` | no | `recruiter`, `behavioral` or `technical`. Leave `interview` out for the skill gaps only. A technical round asks one question per required skill, so it needs at least one. |
| `source` | no | The sending app's name, shown in the confirm window, up to 60 characters. |
| `localOnly` | no | `true` or `false`. Left out, it is `true`. |

Stepwise refuses a package that breaks any of these rules and says which one. It never trims text, fills in a missing value or guesses a stage. It also refuses a package with nothing to practice (every skill evidenced and no stage), and one whose text adds up to more than 15,000 characters, which is the limit for interview grading. Unknown fields are ignored, so later versions can add fields.
