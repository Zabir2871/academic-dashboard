# Khata

Class routine, courses, exams and study plans for a whole department. It runs in the browser and installs on Android, iPhone and computers.

## Put it online (free)

You need a GitHub account and a Vercel account. It takes about 15 minutes.

1. **GitHub.** Create a new private repository. Choose *uploading an existing file*, drag in everything from this folder, and commit.
2. **Vercel.** Choose *Add New, Project* and import the repository. Before you deploy, open *Environment Variables* and add:
   - Name: `SETUP_KEY`
   - Value: a secret phrase only you know, at least 12 characters
3. Press **Deploy**.
4. **Database.** In the Vercel project open *Storage*, create a **Neon** database on the free plan, pick the **Singapore** region, and connect it to the project.
5. Open *Deployments*, press the three dots on the newest one, and choose **Redeploy**.
6. Open your app's address. Enter the setup key and create the SuperUser. This happens only once.

If the app says "Connect a database", step 4 or 5 is not finished.

## First things to do as SuperUser

1. Try the app with *SuperUser dashboard, Overview, Load sample data*. Remove it when you are done.
2. *Semesters*: set the first and last day of each running semester.
3. *Courses*: add core courses, then major and minor courses with their subject area.
4. *App settings*: set a join code, so only your classmates can sign up.
5. Share the address. When your CRs have signed up, open *People, Manage* and make each one CR of their semester.
6. *Database, Download backup*: do this every few weeks.

## Who can do what

| | Student | CR | SuperUser |
|---|---|---|---|
| Own routine, tags, notes, to-dos, pages, study plan | yes | yes | yes |
| Official routine, exams, syllabus, books, topics, days off, notices | see | change, for their semester | change, everywhere |
| Courses, semesters, majors and minors, tags, people, CRs | no | no | yes |
| Dialog fields, labels, example lines, tooltips, database | no | no | yes |

## Good to know

- **Reminders.** Class changes and new exams are sent at once. The daily summaries go out between 7 and 8 in the morning and between 7 and 8 in the evening, Dhaka time. Vercel's free plan does not allow exact times. Each person turns reminders on in Settings. On an iPhone the app has to be on the Home Screen first.
- **Other time zones.** The two times are in `vercel.json`, in UTC.
- **Passwords.** The app has no email, so the SuperUser sets a new password for people who forget theirs. If the SuperUser forgets, use *Forgot your password?* with the setup key.
- **Class ID.** Anyone who can sign up can type any class ID. The join code keeps strangers out, and the SuperUser can correct or remove an account.

## Run it on your own computer

Install Node.js 20.9 or newer, then in this folder:

```
npm install
npm run dev
```

Open http://localhost:3000. Without a `DATABASE_URL` the data is kept in the `.data` folder.

## Files

- `app/` the page, styles and server addresses
- `components/` the screens
- `lib/` database, permissions, notifications
- `shared/` routine and study plan logic, default texts
- `tests/` checks: `npm test`, and `node tests/server.mjs http://localhost:3000` on an empty database
