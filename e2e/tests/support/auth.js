// Sign-in helpers shared by the e2e specs. They drive the real access-code screen.

const { expect } = require("@playwright/test");

// Demo access codes (spec: instructor i1, student s01 in class c1, student t01 in class c2).
const CODES = { instructor: "i1", student: "s01", studentClass2: "t01" };

/** Sign in by typing the code into the field and pressing Enter. */
async function signInWithCode(page, code, { from = "/app/sign-in" } = {}) {
  await page.goto(from);
  await page.getByRole("textbox", { name: "Access code" }).fill(code);
  await page.getByRole("textbox", { name: "Access code" }).press("Enter");
}

async function loginAsInstructor(page) {
  await signInWithCode(page, CODES.instructor);
  await expect(page.getByRole("heading", { level: 1, name: "Instructor home" })).toBeVisible();
}

async function loginAsStudent(page, code = CODES.student) {
  await signInWithCode(page, code);
  await expect(page.getByRole("heading", { level: 1, name: "Student home" })).toBeVisible();
}

async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
}

module.exports = { CODES, signInWithCode, loginAsInstructor, loginAsStudent, signOut };
