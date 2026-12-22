// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetNextMocks, router } from "@/test/next";

vi.mock("next/navigation", async () => (await import("@/test/next")).navigationMock);

import { SetupForm } from "./setup-form";

const push = router.push;

const categories = [
  { slug: "a", name: "Category A" },
  { slug: "b", name: "Category B" },
];
const topicOne = { id: "t1", text: "Tell me about a time you disagreed with a technical decision." };
const topicTwo = { id: "t2", text: "Walk me through a project you led end to end." };
const customOne = { id: "c1", text: "Tell me about a time you pushed back on a stakeholder." };
const customTwo = { id: "c2", text: "How would you handle an ambiguous product roadmap?" };

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let handlers: { topics: FetchHandler; next: FetchHandler; create: FetchHandler };
const toUrl = (input: RequestInfo | URL) => (input instanceof Request ? input.url : input.toString());
const parseBody = (init?: RequestInit) => JSON.parse(typeof init?.body === "string" ? init.body : "");
const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  const url = toUrl(input);
  if (url.startsWith("/api/topics/next")) return Promise.resolve(handlers.next(url, init));
  if (url === "/api/topics" && init?.method === "POST") return Promise.resolve(handlers.create(url, init));
  if (url.startsWith("/api/topics")) return Promise.resolve(handlers.topics(url, init));
  throw new Error(`Unexpected fetch ${url}`);
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const nextCall = () => fetchMock.mock.calls.find(([url]) => toUrl(url) === "/api/topics/next")!;
const createCall = () => fetchMock.mock.calls.find(([url, init]) => url === "/api/topics" && init?.method === "POST")!;

const getUserMedia = vi.fn();

beforeEach(async () => {
  await resetNextMocks();
  getUserMedia.mockReset();
  handlers = {
    topics: () => json({ topics: [topicOne, topicTwo], customTopics: [] }),
    next: () => json({ topic: topicOne }),
    create: () => json({ topic: customOne }, 201),
  };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  localStorage.clear();
  window.history.replaceState(null, "", "/practice");
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

const continueButton = () => screen.getByRole("button", { name: "Continue" });
const speakTime = (name: string) => screen.getByRole("button", { name });

async function getTopic(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Get an interview question" }));
  await screen.findByText(topicOne.text, { selector: "p" });
}

describe("continuing to the record page", () => {
  it("goes to the record page with the topic, speaking time and mode", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);

    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&interviewer=0");
  });

  it("saves the setup in the setup page's address first, so going back restores it", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);
    await user.click(screen.getByRole("radio", { name: "Audio only" }));

    await user.click(continueButton());

    expect(window.location.pathname + window.location.search).toBe(
      "/practice?topic=t1&speak=120&mode=audio&interviewer=0",
    );
  });
});

describe("the setup page", () => {
  it("never asks for the camera or microphone", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);
    await user.click(continueButton());

    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("has no prep time setting", () => {
    render(<SetupForm categories={categories} />);
    expect(screen.queryByLabelText(/Prep time/)).not.toBeInTheDocument();
  });
});

describe("choosing a speaking time", () => {
  it("offers 2, 5 and 10 minutes or unlimited, with 2 minutes chosen at first", () => {
    render(<SetupForm categories={categories} />);
    const group = within(screen.getByRole("group", { name: "Speaking time" }));

    expect(group.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "2 min",
      "5 min",
      "10 min",
      "Unlimited",
    ]);
    expect(speakTime("2 min")).toHaveAttribute("aria-pressed", "true");
    expect(speakTime("5 min")).toHaveAttribute("aria-pressed", "false");
  });

  it.each([
    ["5 min", "300"],
    ["10 min", "600"],
    ["Unlimited", "unlimited"],
  ])("sends %s as speak=%s", async (label, speak) => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);

    await user.click(speakTime(label));

    expect(speakTime(label)).toHaveAttribute("aria-pressed", "true");
    expect(speakTime("2 min")).toHaveAttribute("aria-pressed", "false");
    await user.click(continueButton());
    expect(push).toHaveBeenCalledWith(`/practice/record?topic=t1&speak=${speak}&mode=video&interviewer=0`);
  });
});

describe("choosing a topic", () => {
  it("starts with Continue disabled and a prompt to pick an interview question", () => {
    render(<SetupForm categories={categories} />);
    expect(screen.getByText(/Choose an interview question from the list, or get one at random/)).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
  });

  it("fetches a topic for the selected category and enables Continue", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    await user.click(screen.getByRole("button", { name: "Get an interview question" }));

    expect(await screen.findByText(topicOne.text, { selector: "p" })).toBeInTheDocument();
    const [, init] = nextCall();
    expect(init?.method).toBe("POST");
    expect(parseBody(init)).toEqual({ category: "a" });
    expect(continueButton()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Get another question" })).toBeInTheDocument();
  });

  it("re-rolls to a different topic", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);
    handlers.next = () => json({ topic: topicTwo });

    await user.click(screen.getByRole("button", { name: "Get another question" }));

    expect(await screen.findByText(topicTwo.text, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText(topicOne.text, { selector: "p" })).not.toBeInTheDocument();
  });

  it("lists the category's existing topics and lets the user pick one", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    const picker = await screen.findByLabelText("Question");
    expect(Array.from((picker as HTMLSelectElement).options).map((o) => o.text)).toEqual([
      "Choose a question…",
      topicOne.text,
      topicTwo.text,
    ]);
    handlers.next = () => json({ topic: topicTwo });

    await user.selectOptions(picker, topicTwo.id);

    expect(await screen.findByText(topicTwo.text, { selector: "p" })).toBeInTheDocument();
    expect(parseBody(nextCall()[1])).toEqual({ category: "a", topicId: topicTwo.id });
    expect(continueButton()).toBeEnabled();
  });

  it("hides the picker when the category has no topics, or the list fails to load", async () => {
    handlers.topics = () => json({ topics: [] });
    const { unmount } = render(<SetupForm categories={categories} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByLabelText("Question")).not.toBeInTheDocument();
    unmount();

    handlers.topics = () => json({ error: "boom" }, 500);
    render(<SetupForm categories={categories} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByLabelText("Question")).not.toBeInTheDocument();
  });

  it("reloads the topic list after a roll, since new topics may have been generated", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => u === "/api/topics?category=a")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Get an interview question" }));

    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => u === "/api/topics?category=a")).toHaveLength(2));
  });

  it("shows the server's message when no topic is available", async () => {
    handlers.next = () => json({ error: "You've seen every topic in this category." }, 404);
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    await user.click(screen.getByRole("button", { name: "Get an interview question" }));

    expect(await screen.findByText("You've seen every topic in this category.")).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
  });

  it("shows a connection message when the request fails", async () => {
    handlers.next = () => {
      throw new TypeError("Failed to fetch");
    };
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    await user.click(screen.getByRole("button", { name: "Get an interview question" }));

    expect(await screen.findByText(/Check your connection and try again/)).toBeInTheDocument();
  });

  it("clears the topic and error and loads that category's topics when the category changes", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);

    await user.selectOptions(screen.getByLabelText("Category"), "b");

    expect(screen.queryByText(topicOne.text, { selector: "p" })).not.toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/topics?category=b",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
  });
});

describe("your own topics in the list", () => {
  it("groups the user's custom topics first under 'Your questions', then the rest under 'All questions'", async () => {
    handlers.topics = () => json({ topics: [topicOne], customTopics: [customTwo, customOne] });
    render(<SetupForm categories={categories} />);

    const picker = (await screen.findByLabelText("Question")) as HTMLSelectElement;
    const groups = Array.from(picker.querySelectorAll("optgroup")).map((g) => ({
      label: g.label,
      options: Array.from(g.querySelectorAll("option")).map((o) => o.text),
    }));
    expect(groups).toEqual([
      { label: "Your questions", options: [customTwo.text, customOne.text] },
      { label: "All questions", options: [topicOne.text] },
    ]);
  });

  it("shows the list when the category has only the user's custom topics", async () => {
    handlers.topics = () => json({ topics: [], customTopics: [customOne] });
    render(<SetupForm categories={categories} />);

    const picker = (await screen.findByLabelText("Question")) as HTMLSelectElement;
    expect(Array.from(picker.querySelectorAll("optgroup")).map((g) => g.label)).toEqual(["Your questions"]);
  });

  it("chooses a custom topic from the list like any other", async () => {
    handlers.topics = () => json({ topics: [topicOne], customTopics: [customOne] });
    handlers.next = () => json({ topic: customOne });
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    await user.selectOptions(await screen.findByLabelText("Question"), customOne.id);

    expect(await screen.findByText(customOne.text, { selector: "p" })).toBeInTheDocument();
    expect(parseBody(nextCall()[1])).toEqual({ category: "a", topicId: customOne.id });
  });
});

describe("writing your own topic", () => {
  const writeButton = () => screen.getByRole("button", { name: "Write your own question" });
  const useButton = () => screen.getByRole("button", { name: "Use this question" });
  const field = () => screen.getByLabelText("Your question");

  it("opens a field for the topic when asked", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    expect(screen.queryByLabelText("Your question")).not.toBeInTheDocument();

    await user.click(writeButton());

    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute("maxLength", "300");
    expect(screen.queryByRole("button", { name: "Write your own question" })).not.toBeInTheDocument();
  });

  it("saves the topic in the chosen category and uses it", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.selectOptions(screen.getByLabelText("Category"), "b");
    await user.click(writeButton());

    await user.type(field(), customOne.text);
    await user.click(useButton());

    expect(await screen.findByText(customOne.text, { selector: "p" })).toBeInTheDocument();
    expect(parseBody(createCall()[1])).toEqual({ category: "b", text: customOne.text });
    expect(screen.queryByLabelText("Your question")).not.toBeInTheDocument();
    expect(continueButton()).toBeEnabled();

    await user.click(continueButton());
    expect(push).toHaveBeenCalledWith("/practice/record?topic=c1&speak=120&mode=video&interviewer=0");
  });

  it("adds the saved topic to 'Your questions' and selects it there", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.click(writeButton());

    await user.type(field(), customOne.text);
    await user.click(useButton());

    const picker = (await screen.findByLabelText("Question")) as HTMLSelectElement;
    await waitFor(() => expect(picker).toHaveValue(customOne.id));
    expect(picker.querySelector('optgroup[label="Your questions"]')?.textContent).toBe(customOne.text);
  });

  it("submits with Enter", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.click(writeButton());

    await user.type(field(), `${customOne.text}{Enter}`);

    expect(await screen.findByText(customOne.text, { selector: "p" })).toBeInTheDocument();
  });

  it("keeps Use this question disabled until there are at least 3 characters besides spaces", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.click(writeButton());

    expect(useButton()).toBeDisabled();
    await user.type(field(), "  ab  ");
    expect(useButton()).toBeDisabled();
    await user.type(field(), "c");
    expect(useButton()).toBeEnabled();
  });

  it("shows the server's message and keeps the text when saving is refused", async () => {
    handlers.create = () => json({ error: "Keep the topic to 300 characters or fewer." }, 400);
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.click(writeButton());

    await user.type(field(), "Something");
    await user.click(useButton());

    expect(await screen.findByText("Keep the topic to 300 characters or fewer.")).toBeInTheDocument();
    expect(field()).toHaveValue("Something");
    expect(continueButton()).toBeDisabled();
  });

  it("shows a connection message when saving fails to send", async () => {
    handlers.create = () => {
      throw new TypeError("Failed to fetch");
    };
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await user.click(writeButton());

    await user.type(field(), "Something");
    await user.click(useButton());

    expect(await screen.findByText(/Couldn't save your question. Check your connection/)).toBeInTheDocument();
  });

  it("closes and clears the field on Cancel, keeping the chosen topic", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);
    await user.click(writeButton());
    await user.type(field(), "Half a thought");

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByLabelText("Your question")).not.toBeInTheDocument();
    expect(screen.getByText(topicOne.text, { selector: "p" })).toBeInTheDocument();
    await user.click(writeButton());
    expect(field()).toHaveValue("");
  });
});

describe("choosing the recording mode", () => {
  it("offers video and audio, or audio only, with video selected first", () => {
    render(<SetupForm categories={categories} />);
    expect(screen.getByRole("radio", { name: "Video and audio" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Audio only" })).not.toBeChecked();
  });

  it("sends audio only to the record page", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);

    await user.click(screen.getByRole("radio", { name: "Audio only" }));
    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=audio&interviewer=0");
  });

  it("remembers the last choice in this browser", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SetupForm categories={categories} />);
    await user.click(screen.getByRole("radio", { name: "Audio only" }));
    unmount();

    render(<SetupForm categories={categories} />);

    expect(await screen.findByRole("radio", { name: "Audio only" })).toBeChecked();
  });

  it("still works when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    expect(screen.getByRole("radio", { name: "Video and audio" })).toBeChecked();
    await getTopic(user);

    await user.click(screen.getByRole("radio", { name: "Audio only" }));
    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=audio&interviewer=0");
  });
});

describe("Virtual Interviewer", () => {
  const interviewerToggle = () => screen.getByRole("checkbox", { name: "Virtual Interviewer" });

  it("defaults to off", () => {
    render(<SetupForm categories={categories} />);
    expect(interviewerToggle()).not.toBeChecked();
  });

  it("forwards interviewer=1 to the record page and saves it in history when enabled", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    await getTopic(user);

    await user.click(interviewerToggle());
    expect(interviewerToggle()).toBeChecked();
    await user.click(continueButton());

    expect(window.location.pathname + window.location.search).toBe(
      "/practice?topic=t1&speak=120&mode=video&interviewer=1",
    );
    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&interviewer=1");
  });

  it("remembers the speaker's choice in this browser", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SetupForm categories={categories} />);
    await user.click(interviewerToggle());
    unmount();

    const second = render(<SetupForm categories={categories} />);
    expect(await screen.findByRole("checkbox", { name: "Virtual Interviewer" })).toBeChecked();

    await user.click(interviewerToggle());
    second.unmount();

    render(<SetupForm categories={categories} />);
    expect(await screen.findByRole("checkbox", { name: "Virtual Interviewer" })).not.toBeChecked();
  });

  it("still works when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);
    expect(interviewerToggle()).not.toBeChecked();
    await getTopic(user);

    await user.click(interviewerToggle());
    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&interviewer=1");
  });

  it("prefers initial.interviewer over the stored browser preference", () => {
    localStorage.setItem("chittle:virtual-interviewer", "1");
    const { unmount } = render(<SetupForm categories={categories} initial={{ interviewer: false }} />);
    expect(interviewerToggle()).not.toBeChecked();
    unmount();

    localStorage.setItem("chittle:virtual-interviewer", "0");
    render(<SetupForm categories={categories} initial={{ interviewer: true }} />);
    expect(interviewerToggle()).toBeChecked();
  });

  it("uses the stored preference when initial.interviewer is omitted", () => {
    localStorage.setItem("chittle:virtual-interviewer", "1");
    render(<SetupForm categories={categories} initial={{ speakSeconds: 600 }} />);
    expect(interviewerToggle()).toBeChecked();
  });
});

describe("coming back from the record page", () => {
  const initial = { category: "b", topic: topicTwo, speakSeconds: 300, mode: "audio" as const };

  it("prefills the category, topic, speaking time and mode", () => {
    render(<SetupForm categories={categories} initial={initial} />);

    expect(screen.getByLabelText("Category")).toHaveValue("b");
    expect(screen.getByText(topicTwo.text, { selector: "p" })).toBeInTheDocument();
    expect(speakTime("5 min")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("radio", { name: "Audio only" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Get another question" })).toBeInTheDocument();
  });

  it("continues with the prefilled setup without fetching a topic", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} initial={initial} />);

    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t2&speak=300&mode=audio&interviewer=0");
    expect(fetchMock.mock.calls.some(([url]) => toUrl(url) === "/api/topics/next")).toBe(false);
  });

  it("prefers the mode it was given over the one remembered in this browser", () => {
    localStorage.setItem("chittle:practice-mode", "video");
    render(<SetupForm categories={categories} initial={initial} />);
    expect(screen.getByRole("radio", { name: "Audio only" })).toBeChecked();
  });

  it("uses the remembered mode when it isn't given one", () => {
    localStorage.setItem("chittle:practice-mode", "audio");
    render(<SetupForm categories={categories} initial={{ speakSeconds: 600 }} />);
    expect(screen.getByRole("radio", { name: "Audio only" })).toBeChecked();
    expect(speakTime("10 min")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps an unlimited speaking time rather than falling back to the default", () => {
    render(<SetupForm categories={categories} initial={{ speakSeconds: null }} />);
    expect(speakTime("Unlimited")).toHaveAttribute("aria-pressed", "true");
    expect(speakTime("2 min")).toHaveAttribute("aria-pressed", "false");
  });
});

describe("attaching a story", () => {
  const stories = [
    { id: "s1", title: "Zero-downtime billing migration" },
    { id: "s2", title: "Resolving an architecture deadlock" },
  ];

  it("hides the story picker when the speaker has no stories", () => {
    render(<SetupForm categories={categories} stories={[]} />);
    expect(screen.queryByLabelText(/Story/)).not.toBeInTheDocument();
  });

  it("lets the speaker optionally attach a story and forwards it to the record page", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} stories={stories} />);
    await getTopic(user);

    const picker = screen.getByLabelText("Story (optional)");
    expect(picker).toHaveValue("");
    await user.selectOptions(picker, "s1");
    await user.click(continueButton());

    expect(window.location.pathname + window.location.search).toBe(
      "/practice?topic=t1&speak=120&mode=video&story=s1&interviewer=0",
    );
    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&story=s1&interviewer=0");
  });

  it("prefills an initial storyId and lets the speaker clear it back to none", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} stories={stories} initial={{ topic: topicOne, storyId: "s2" }} />);

    const picker = screen.getByLabelText("Story (optional)");
    expect(picker).toHaveValue("s2");

    await user.selectOptions(picker, "");
    await user.click(continueButton());

    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&interviewer=0");
  });
});

describe("choosing a Target Role", () => {
  const roles = [
    { id: "r1", title: "Staff Backend Engineer", company: "Monzo" },
    { id: "r2", title: "Principal Engineer", company: null },
  ];

  it("defaults to General interview and lists the speaker's Target Roles", () => {
    render(<SetupForm categories={categories} targetRoles={roles} />);

    const select = screen.getByLabelText("Target Role");
    expect(select).toHaveValue("");
    const options = within(select).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "General interview",
      "Staff Backend Engineer · Monzo",
      "Principal Engineer",
    ]);
  });

  it("sends the selected targetRoleId when requesting a question and carries it to the record page", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} targetRoles={roles} />);

    await user.selectOptions(screen.getByLabelText("Target Role"), "r1");
    await getTopic(user);

    expect(parseBody(nextCall()[1])).toEqual({ category: "a", targetRoleId: "r1" });

    await user.click(continueButton());

    expect(window.location.pathname + window.location.search).toBe(
      "/practice?topic=t1&speak=120&mode=video&role=r1&interviewer=0",
    );
    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&role=r1&interviewer=0");
  });

  it("omits targetRoleId when General interview is selected", async () => {
    const user = userEvent.setup();
    render(<SetupForm categories={categories} targetRoles={roles} initial={{ targetRoleId: "r1" }} />);

    expect(screen.getByLabelText("Target Role")).toHaveValue("r1");
    await user.selectOptions(screen.getByLabelText("Target Role"), "");
    await getTopic(user);

    expect(parseBody(nextCall()[1])).toEqual({ category: "a" });

    await user.click(continueButton());
    expect(push).toHaveBeenCalledWith("/practice/record?topic=t1&speak=120&mode=video&interviewer=0");
  });
});

describe("category switching, race conditions, and non-JSON errors", () => {
  it("immediately clears the previous Category's question dropdown while the new Category loads", async () => {
    let resolveCategoryB!: (res: Response) => void;
    handlers.topics = (url) => {
      if (url.includes("category=b")) {
        return new Promise((resolve) => {
          resolveCategoryB = resolve;
        });
      }
      return json({ topics: [topicOne], customTopics: [customOne] });
    };

    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    // Wait for Category A options to appear.
    await screen.findByLabelText("Question");
    expect(screen.getByRole("option", { name: topicOne.text })).toBeInTheDocument();

    // Switch to Category B while its topics request is still pending.
    await user.selectOptions(screen.getByLabelText("Category"), "b");

    // Previous Category A questions must be cleared immediately.
    expect(screen.queryByLabelText("Question")).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: topicOne.text })).not.toBeInTheDocument();

    resolveCategoryB(json({ topics: [topicTwo], customTopics: [] }));
    await screen.findByRole("option", { name: topicTwo.text });
  });

  it("ignores a stale in-flight topic fetch from an earlier Category after switching Category", async () => {
    let resolveStaleNext!: (res: Response) => void;
    handlers.next = (_url, init) => {
      const body = parseBody(init);
      if (body.category === "a") {
        return new Promise((resolve) => {
          resolveStaleNext = resolve;
        });
      }
      return json({ topic: topicTwo });
    };

    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    // Start fetching a topic for Category A (in flight).
    await user.click(screen.getByRole("button", { name: "Get an interview question" }));
    // Switch to Category B before Category A's fetch settles.
    await user.selectOptions(screen.getByLabelText("Category"), "b");

    // Resolve the stale Category A fetch; it must NOT populate Category B's topic.
    resolveStaleNext(json({ topic: topicOne }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Get an interview question" })).toBeEnabled());
    expect(screen.queryByText(topicOne.text, { selector: "p" })).not.toBeInTheDocument();
    expect(continueButton()).toBeDisabled();
  });

  it("shows a server error message rather than 'Check your connection' on non-JSON 5xx responses", async () => {
    handlers.next = () => new Response("<html>502 Bad Gateway</html>", { status: 502 });
    handlers.create = () => new Response("<html>500 Internal Server Error</html>", { status: 500 });

    const user = userEvent.setup();
    render(<SetupForm categories={categories} />);

    await user.click(screen.getByRole("button", { name: "Get an interview question" }));
    const nextError = await screen.findByText("Couldn't get a question.");
    expect(nextError).toBeInTheDocument();
    expect(screen.queryByText(/Check your connection/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Write your own question" }));
    await user.type(screen.getByLabelText("Your question"), "How do you mentor junior engineers?");
    await user.click(screen.getByRole("button", { name: "Use this question" }));

    const saveError = await screen.findByText("Couldn't save your question.");
    expect(saveError).toBeInTheDocument();
    expect(screen.queryByText(/Check your connection/i)).not.toBeInTheDocument();
  });
});
