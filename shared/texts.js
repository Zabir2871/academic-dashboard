// Every label, example line (hint) and tooltip (tip) that the SuperUser can reword.
// Form fields: [label, hint, tip]. Plain texts: a string.
const FIELDS = {
  'form.auth': {
    name: ['Full name', 'As it appears on your ID card', 'Your CR and the SuperUser see this name.'],
    nickname: ['Nickname', 'What friends call you', 'The app greets you with this.'],
    class_id: ['Class ID', 'e.g. 27-114', 'You sign in with this. Capital letters and spaces do not matter.'],
    password: ['Password', 'At least 6 characters', 'If you forget it, the SuperUser can set a new one for you.'],
    join_code: ['Join code', 'Ask your CR', 'Keeps people outside your class from joining.'],
    setup_key: ['Setup key', 'The SETUP_KEY from Vercel', 'Proves that you own this app. It is the value you typed when you deployed it.'],
  },
  'form.routine': {
    tag_id: ['Tag', '', 'What kind of entry this is. The tag decides the colour, the reminders and how the study planner treats it.'],
    course_id: ['Course', 'No course', 'Only students who take this course will see it.'],
    title: ['Title', 'e.g. CT 2, Chapter 4 quiz', 'Leave it empty for a normal class. The course name is used.'],
    repeat: ['How often', '', 'Weekly for fixed classes. Once for exams, deadlines and extra classes.'],
    weekdays: ['Days', '', 'Pick two days to add both classes in one go.'],
    date: ['Date', '', 'The day of the exam or class, or the day it is due.'],
    start_time: ['Starts', '', 'For a deadline, use the last time you can submit.'],
    end_time: ['Ends', '', 'Leave it empty for a deadline.'],
    room: ['Room', 'e.g. Room 402', 'Where it takes place. Also goes into calendar reminders.'],
    from_date: ['First class', '', 'Leave it empty to follow the semester dates.'],
    until_date: ['Last class', '', 'Leave it empty to follow the semester dates.'],
    chapter_ids: ['Syllabus', '', 'The chapters this covers. The study planner spreads them over the days before.'],
    marks: ['Marks', 'e.g. 20', 'Total marks.'],
    link: ['Link', 'https://', 'A question bank, a Drive folder or a meeting link.'],
    details: ['Details', 'Anything students should know or bring', 'Shown when someone opens this entry.'],
    apply_from: ['Change it from', '', 'Earlier classes keep their old time, and everyone keeps their notes.'],
  },
  'form.personal': {
    tag_id: ['Tag', '', 'Use a shared tag or make your own.'],
    course_id: ['Course', 'No course', 'Link it to a course if it belongs to one.'],
    title: ['Title', 'e.g. Tuition, Gym, Group study', 'Only you can see your personal routine.'],
    repeat: ['How often', '', 'Weekly for habits. Once for a single plan.'],
    weekdays: ['Days', '', 'Pick every day it happens.'],
    date: ['Date', '', 'The day it happens.'],
    start_time: ['Starts', '', 'The study planner keeps this time free.'],
    end_time: ['Ends', '', 'The study planner starts again after this.'],
    room: ['Place', 'e.g. Library', 'Where it takes place.'],
    from_date: ['First time', '', 'Leave it empty to start now.'],
    until_date: ['Last time', '', 'Leave it empty to keep it going.'],
    chapter_ids: ['Syllabus', '', 'The chapters it covers.'],
    marks: ['Marks', 'e.g. 20', 'Total marks, if any.'],
    link: ['Link', 'https://', 'A page or a meeting link.'],
    details: ['Details', 'A note to yourself', 'Shown when you open this entry.'],
    apply_from: ['Change it from', '', 'Earlier entries keep their old time.'],
  },
  'form.course': {
    title: ['Course title', 'e.g. Financial Management', 'The full name.'],
    code: ['Course code', 'e.g. FIN 202', 'As written in the syllabus.'],
    short: ['Short name', 'e.g. FIN', 'Used in the routine and on phones, where space is tight.'],
    semester_id: ['Semester', '', 'Moving a course takes its routine with it.'],
    kind: ['Type', '', 'Core courses go to everyone in the semester. Major and minor courses go to students who pick them.'],
    track_id: ['Subject area', '', 'Students who choose this major or minor can pick the course.'],
    credit: ['Credit', 'e.g. 3', 'Credit hours.'],
    instructor: ['Instructor', 'e.g. Dr. Rahman', 'Who teaches it.'],
    instructor_contact: ['Contact', 'Email, phone or office hours', 'How students can reach the instructor.'],
    room: ['Usual room', 'e.g. Room 402', 'Filled in for you when you add a class.'],
    link: ['Course link', 'Drive folder or Classroom', 'Opens from the course page.'],
    description: ['About the course', 'What this course covers', 'Shown at the top of the course page.'],
    marking: ['Marks breakdown', 'e.g. Attendance 10, CT 20, Mid 20, Final 50', 'How the total is divided.'],
    color: ['Colour', '', 'The colour of this course in the routine.'],
  },
  'form.book': {
    title: ['Book', 'e.g. Principles of Managerial Finance', 'The title on the cover.'],
    author: ['Author', 'e.g. Gitman', 'Family name is enough.'],
    edition: ['Edition', 'e.g. 14th', 'The edition the instructor follows.'],
    link: ['Link', 'PDF or shop link', 'Where to get it.'],
    note: ['Note', 'e.g. Only for chapters 3 to 5', 'What it is for.'],
  },
  'form.chapter': {
    title: ['Chapter', 'One per line to add many', 'Paste a whole syllabus. Each line becomes a chapter.'],
    topics: ['Topics', 'What is inside the chapter', 'Shown under the chapter on the course page.'],
  },
  'form.todo': {
    title: ['To-do', 'e.g. Print the assignment', 'Press Enter to add it.'],
    due_date: ['Due', '', 'It shows on Home when the day comes.'],
    course_id: ['Course', 'No course', 'Link it to a course.'],
    note: ['Note', 'More about it', 'Only you can see this.'],
  },
  'form.session': {
    title: ['What to study', 'e.g. FIN: solve problems 3 to 8', 'Be specific, so starting is easy.'],
    course_id: ['Course', 'No course', 'Link it to a course.'],
    date: ['Date', '', 'The day you will study.'],
    start_time: ['Starts', '', 'The planner works around sessions you add yourself.'],
    end_time: ['Ends', '', 'The planner works around sessions you add yourself.'],
  },
  'form.study': {
    session: ['Session length', '', 'Longer work is split into sessions of this many minutes.'],
    rest: ['Break between', '', 'Minutes of rest between two sessions.'],
    cap: ['Most in one day', '', 'The planner never goes over this. When time is short, exams come first.'],
  },
  'form.note': {
    body: ['Your notes', 'What did the teacher cover today? Write it before you forget.', 'Only you can read this. Saved as you type.'],
    topic: ['Topic taught', 'e.g. Bond pricing, with two examples', 'Everyone in the course sees this under past classes.'],
  },
  'form.notice': {
    title: ['Notice', 'e.g. Bring calculators tomorrow', 'Goes to everyone in the semester, or only one course.'],
    body: ['More', 'Optional', 'Shown under the notice.'],
    course_id: ['Who gets it', 'Everyone in the semester', 'Pick a course to tell only its students.'],
  },
  'form.holiday': {
    title: ['Reason', 'e.g. Eid holiday', 'Shown on the days off.'],
    from_date: ['First day off', '', 'Weekly classes are hidden on these days. Exams stay.'],
    until_date: ['Last day off', '', 'Leave it empty for a single day.'],
  },
};
const TEXTS = {
  'install.title': 'Put {app} on your phone',
  'install.body': 'It opens like any other app, works when the network drops, and can remind you about exams in the notification bar.',
  'install.button': 'Install the app',
  'install.later': 'Continue in the browser',
  'auth.signin': 'Sign in',
  'auth.signup': 'Create your account',
  'auth.tagline': 'Your routine, courses and study plan in one place.',
  'enroll.title': 'Which semester are you in?',
  'enroll.core': 'Core courses are added for you.',
  'home.free': 'No classes. The day is yours.',
  'home.week': 'Next 7 days',
  'home.week.tip': 'Classes, exams and your own plans for the coming week. Open a day to see it in full.',
  'home.upcoming': 'Coming up',
  'home.upcoming.tip': 'Exams and deadlines for the next 30 days, nearest first.',
  'home.study': 'Study today',
  'home.study.tip': 'From your study plan. Tick a session when you finish it.',
  'home.todos': 'To-do',
  'home.todos.tip': 'Things due soon and things without a date.',
  'routine.title': 'Routine',
  'routine.tip': 'Official classes from your CR, together with your own plans.',
  'courses.title': 'Courses',
  'courses.tip': 'Instructor, books, syllabus, classes and exams of each course.',
  'classes.title': 'Past classes',
  'classes.tip': 'What was taught, and what you wrote down.',
  'study.title': 'Study plan',
  'study.tip': 'Set the rules once. The plan rebuilds itself when an exam is added or moved.',
  'study.off': 'Turn on the auto plan and it fills your free hours: daily reading, more time before exams, and work on assignments before they are due.',
  'todos.title': 'To-do',
  'todos.tip': 'Your own list. Nobody else can see it.',
  'pages.title': 'Pages',
  'pages.tip': 'Free notes on anything: formulas, summaries, ideas.',
  'notifications.title': 'Notifications',
  'settings.title': 'Settings',
  'cr.title': 'CR dashboard',
  'cr.tip': 'Everything here is shared with the whole semester.',
  'super.title': 'SuperUser dashboard',
  'super.tip': 'Everything in the app can be changed from here.',
  'calendar.tip': 'Google and Apple check this link by themselves. Google can take several hours to show a change, so add exams one by one if you need the reminder on time.',
};

export const DEFAULT_TEXTS = {};
export const TEXT_GROUPS = [];
const NAMES = { 'form.auth': 'Sign in and sign up', 'form.routine': 'Routine dialog', 'form.personal': 'Personal routine dialog', 'form.course': 'Course form', 'form.book': 'Book form', 'form.chapter': 'Chapter form', 'form.todo': 'To-do form', 'form.session': 'Study session form', 'form.study': 'Study plan settings', 'form.note': 'Class notes', 'form.notice': 'Notice form', 'form.holiday': 'Days off form' };
for (const [g, fields] of Object.entries(FIELDS)) {
  const rows = [];
  for (const [f, [label, hint, tip]] of Object.entries(fields)) {
    for (const [kind, v] of [['label', label], ['hint', hint], ['tip', tip]]) { DEFAULT_TEXTS[`${g}.${f}.${kind}`] = v; if (kind !== 'hint' || v) rows.push({ key: `${g}.${f}.${kind}`, kind, field: label }); }
  }
  TEXT_GROUPS.push({ id: g, name: NAMES[g], rows });
}
TEXT_GROUPS.push({ id: 'screens', name: 'Screen titles and messages', rows: Object.keys(TEXTS).map((key) => ({ key, kind: key.endsWith('.tip') ? 'tip' : 'text', field: TEXTS[key].slice(0, 40) })) });
Object.assign(DEFAULT_TEXTS, TEXTS);
export const FORM_FIELDS = Object.fromEntries(['routine', 'personal', 'course'].map((f) => [f, Object.keys(FIELDS[`form.${f}`])]));
// Fields the app cannot work without: they can be reworded, not hidden.
export const FIXED_FIELDS = ['tag_id', 'course_id', 'repeat', 'weekdays', 'date', 'start_time', 'end_time', 'apply_from', 'semester_id', 'kind', 'track_id', 'color'];
