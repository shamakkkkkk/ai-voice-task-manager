/** Shared by the server, which enforces them, and the forms, which keep people from running into them. */
export const LIMITS = {
  phrase: 1000, // characters in one command
  title: 200,
  notes: 2000,
  tag: 24,
  tags: 5,
  changes: 500, // tasks touched by one change set
  queue: 50, // change sets in one request
  tasksPerUser: 2000,
};
