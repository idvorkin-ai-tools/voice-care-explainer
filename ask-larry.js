/* "Ask Larry" by a finished take: one tap puts its numbers, never its sound, into this page's chat with Larry.
   Any part of the page can use it:
     const ask = AskLarry(host, get)   host: an empty element. get(): { title, exercise, takes, more } as StrawTake.pack() takes them, or null while there is nothing to show
     ask.update()                      call it when the take has changed; ask.show() when only what get() answers may have
   A [data-ask-note] element anywhere on the page shows and hides with the connection.
   The chat is the comment tool's (annotate.js), which reaches Larry only from Igor's own devices. Unless that tool says Larry answers, nothing shows. */
(() => {
  const by = (id) => document.getElementById(id), all = [];
  /** Comments are on and Larry has answered this very page: the tool's own dot is green or amber. */
  const connected = () => !!(window.blogAnnotate?.enabled?.() && window.blogAnnotate.chat?.send && by('blog-annot-chat-text') && /^(idle|busy)$/.test(by('blog-annot-larry-dot')?.dataset.state));

  /** Resolves to what to tell him. */
  async function send(text) {
    // ponytail: the tool sends what is in its box, so the text goes through there. A send(text) in annotate.js would replace these lines.
    const box = by('blog-annot-chat-text');
    if (box.value.trim()) return [false, 'There is an unsent message in the chat. Send or clear it first, then tap again.'];
    box.value = text; await window.blogAnnotate.chat.send();
    if (box.value === text) { box.value = ''; return [false, 'The chat is still sending something. Try again in a moment.']; }
    const mine = [...document.querySelectorAll('#blog-annot-chat-log [data-state=unsent]')].some((m) => m.textContent.includes(text.slice(-60)));
    return mine ? [true, 'Not sent yet. It waits in the chat: open it and tap Retry.'] : [true, 'Sent. Larry answers in the chat.'];
  }

  window.AskLarry = (host, get) => {
    host.classList.add('ask'); host.hidden = true;
    host.innerHTML = '<button type="button">Ask Larry</button><p>Sends the numbers, not your voice, to Larry.</p><p role="status" hidden></p>';
    const [button, , said] = host.children; let done = false, turn = 0; // turn: which take, so a late answer never lands on the next one
    const tell = (words) => { said.textContent = words; said.hidden = !words; };
    const show = () => { host.hidden = !connected() || !get(); button.disabled = done; };
    button.onclick = async () => {
      const take = get(); if (!take || done || !connected()) return show();
      const mine = turn; done = true; show(); tell('Sending…');
      try { const [gone, words] = await send(StrawTake.pack(take)); if (turn === mine) { done = gone; tell(words); } } catch (e) { if (turn === mine) { done = false; tell(`That didn't work (${e.message}).`); } }
      show();
    };
    const me = { show, update() { turn++; done = false; tell(''); show(); } };
    all.push(me); return me;
  };
  setInterval(() => { // the connection comes and goes
    all.forEach((a) => a.show()); const on = connected(); for (const e of document.querySelectorAll('[data-ask-note]')) e.hidden = !on;
  }, 2000);
})();
