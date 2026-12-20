const $ = (s) => document.querySelector(s);
const make = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};
function icon(name, el = make("i")) {
  el.style.setProperty("--icon", 'url("/icons/' + name + '.svg")');
  el.setAttribute("aria-hidden", "true");
  return el;
}
document.querySelectorAll("[data-i]").forEach((i) => icon(i.dataset.i, i));
const mobile = matchMedia("(max-width:850px)");
function sidebar(show) {
  document.body.classList.toggle("closed", !show);
}
sidebar(!mobile.matches);
mobile.onchange = () => sidebar(!mobile.matches);
$("#collapse").onclick = $("#shade").onclick = () => sidebar(false);
$("#expand").onclick = () => sidebar(true);
const conversations = [],
  tickets = [];
let chat = null,
  busy = false,
  spoken = true,
  recognition = null,
  playing = null;
const field = $("#question"),
  status = $("#status"),
  mic = $("#mic");
const ideas = [
  [
    "calendar-days",
    "#e4f1e7",
    "#30765b",
    "Leave balance",
    "How much leave do I have left?",
  ],
  [
    "key-round",
    "#fdf0da",
    "#a76a1f",
    "Password reset",
    "How do I reset my password?",
  ],
  ["house", "#e9eefa", "#4b6cab", "Remote work", "Can I work from home?"],
  [
    "headset",
    "#f1eafb",
    "#8059a8",
    "IT support",
    "Create a ticket for a VPN issue.",
  ],
];
for (const [name, bg, color, title, query] of ideas) {
  const btn = make("button"),
    badge = make("div", "badge"),
    label = make("span", "", title);
  badge.style.background = bg;
  badge.style.color = color;
  badge.append(icon(name));
  label.append(make("small", "", query));
  btn.append(badge, label, icon("arrow-up-right", make("i", "arrow")));
  btn.onclick = () => {
    field.value = query;
    field.focus();
  };
  $("#ideas").append(btn);
}
function render() {
  $("#content").classList.toggle("chat", !!chat);
  const thread = $("#thread"),
    history = $("#history");
  history.replaceChildren();
  thread.replaceChildren();
  if (!conversations.length)
    history.append(make("p", "", "Your chats will appear here."));
  for (const item of conversations) {
    const btn = make("button", item === chat ? "active" : "");
    btn.append(
      icon("message-square"),
      make("span", "", item[0]?.question || "New chat"),
    );
    btn.onclick = () => switchChat(item);
    history.append(btn);
  }
  for (const r of chat || []) {
    const msg = make("div", "reply"),
      head = make("div", "reply-head"),
      logo = make("img");
    logo.src = "/mark.svg";
    logo.width = 27;
    logo.alt = "";
    head.append(logo, "Relay");
    const play = make("button", "play");
    play.title = "Read aloud";
    play.setAttribute("aria-label", "Read aloud");
    play.append(icon("volume-2"));
    play.onclick = () => speak(r.answer, play);
    head.append(play);
    msg.append(head, make("p", "", r.answer));
    if (r.source) {
      const link = make(r.source.id ? "button" : "div", "cite");
      link.append(
        icon(r.source.id ? "book-open" : "database"),
        r.source.title + " · " + r.source.section,
      );
      if (r.source.id) link.onclick = () => library(r.source.id);
      msg.append(link);
    }
    if (!busy && r === chat.at(-1) && r.stage) {
      const options = make("div", "followup");
      const choices =
        r.stage === "suggest"
          ? [["Open a ticket", "Open a ticket for this"]]
          : r.stage === "confirm"
            ? [
                ["Yes, create it", "Yes, create it"],
                ["Cancel", "Cancel"],
              ]
            : [];
      for (const [label, request] of choices) {
        const action = make("button", "cite", label);
        action.prepend(icon(label === "Cancel" ? "x" : "ticket"));
        action.onclick = () => {
          if (!recognition) ask(request);
        };
        options.append(action);
      }
      msg.append(options);
    }
    thread.append(make("div", "bubble", r.question), msg);
  }
  if (busy) thread.append(make("p", "reply", "Checking…"));
  $("#content").scrollTop = $("#content").scrollHeight;
  $("#count").textContent = tickets.length || "";
}
function switchChat(item) {
  if (busy) return;
  stop();
  recognition?.abort();
  chat = item;
  field.value = "";
  status.textContent = "";
  if (mobile.matches) sidebar(false);
  render();
  field.focus();
}
$("#new").onclick = () => switchChat(null);
function modal(title) {
  if (mobile.matches) sidebar(false);
  $("#details").replaceChildren();
  $("h2").textContent = title;
  $("dialog").showModal();
  return $("#details");
}
$("#close").onclick = () => $("dialog").close();
$("#tickets").onclick = () => {
  const body = modal("My tickets");
  body.append(
    make(
      "p",
      "",
      tickets.length
        ? "Mock requests from this session."
        : "No tickets yet. Try “Create a ticket for a VPN issue.”",
    ),
  );
  for (const t of tickets)
    body.append(make("p", "", "#" + t.number + " · " + t.category + " · Open"));
};
async function library(id) {
  const body = modal("Policy library");
  try {
    const docs = await (await fetch("/api/policies")).json();
    for (const d of docs.filter((d) => !id || d.id === id)) {
      const row = make("details");
      row.open = !!id;
      row.append(
        make("summary", "", d.area.toUpperCase() + " · " + d.section),
        d.body,
      );
      body.append(row);
    }
  } catch {
    body.textContent = "Could not load policies.";
  }
}
$("#library").onclick = () => library();
function stop() {
  window.speechSynthesis?.cancel();
  if (playing) playing.replaceChildren(icon("volume-2"));
  playing = null;
}
function speak(answer, btn) {
  const wasPlaying = playing === btn;
  stop();
  if (wasPlaying) return;
  if (!window.speechSynthesis) {
    status.textContent = "Speech unavailable.";
    return;
  }
  const voice = new SpeechSynthesisUtterance(answer);
  voice.lang = "en-US";
  playing = btn;
  btn.replaceChildren(icon("square"));
  voice.onend = voice.onerror = (e) => {
    if (playing !== btn) return;
    playing = null;
    btn.replaceChildren(icon("volume-2"));
    if (e.error) status.textContent = "Playback unavailable.";
  };
  speechSynthesis.speak(voice);
}
$("#sound").onclick = () => {
  spoken = !spoken;
  $("#sound").setAttribute("aria-checked", spoken);
  icon(spoken ? "volume-2" : "volume-x", $("#sound i"));
  if (!spoken) stop();
};
async function ask(question, voice = false) {
  if (busy || !question.trim()) return;
  stop();
  status.textContent = "";
  field.value = "";
  busy = true;
  $("#send").disabled = mic.disabled = true;
  if (!chat) {
    chat = [];
    conversations.unshift(chat);
  }
  render();
  try {
    const response = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, context: chat.at(-1)?.context }),
    });
    const r = await response.json();
    if (!response.ok) throw Error(r.error);
    chat.push(r);
    if (r.ticket) tickets.unshift(r.ticket);
  } catch {
    chat.push({
      question: "Request failed",
      answer:
        "I could not process that request. Check the connection and try again.",
    });
  } finally {
    busy = false;
    $("#send").disabled = mic.disabled = false;
    render();
  }
  if (spoken && voice)
    speak(chat.at(-1).answer, $("#thread .reply:last-child .play"));
}
$("#composer").onsubmit = (e) => {
  e.preventDefault();
  if (!recognition) ask(field.value);
};
field.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("#composer").requestSubmit();
  }
};
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
mic.onclick = () => {
  if (recognition) {
    recognition.abort();
    return;
  }
  if (!Recognition) {
    status.textContent = "Try voice in Chrome or type below.";
    return;
  }
  stop();
  const rec = (recognition = new Recognition());
  rec.lang = "en-US";
  rec.interimResults = false;
  rec.continuous = false;
  mic.classList.add("listening");
  $("#mic span").textContent = "Listening…";
  status.textContent = "";
  rec.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    if (transcript.length > 500) {
      status.textContent = "Please ask a shorter question.";
      return;
    }
    ask(transcript, true);
  };
  rec.onerror = (e) => {
    if (e.error !== "aborted")
      status.textContent =
        e.error === "not-allowed"
          ? "Allow mic access to speak."
          : "Speech unavailable. Please type.";
  };
  rec.onend = () => {
    recognition = null;
    mic.classList.remove("listening");
    $("#mic span").textContent = "Ask by voice";
  };
  try {
    rec.start();
  } catch {
    rec.onend();
    status.textContent = "Could not start microphone.";
  }
};
render();
