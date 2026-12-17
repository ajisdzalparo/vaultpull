const { app, Menu } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "vp-ui-"));
app.setPath("userData", dir);
app.once("browser-window-created", (_, win) => {
  const wc = win.webContents;
  const js = (code) =>
    wc.executeJavaScript(code).catch((e) => {
      throw Error(code + " " + e.message);
    });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (code) => {
    for (let i = 0; i < 150; i++) {
      if (await js("Promise.resolve(" + code + ").then(Boolean)")) return;
      await wait(100);
    }
    throw Error(code);
  };
  const click = async (selector) => {
    await js(
      "document.querySelector(" + JSON.stringify(selector) + ").click()",
    );
    await wait(250);
  };
  wc.once("did-finish-load", async () => {
    try {
      assert.equal(Menu.getApplicationMenu(), null);
      await until("document.querySelector('.auth')");
      await click(".lang");
      await until("document.documentElement.lang==='en'");
      await js(
        "document.querySelectorAll('.auth input').forEach(el=>el.value='temporary-test-only');document.querySelector('.auth form').requestSubmit()",
      );
      await until("document.querySelectorAll('.stats section').length===7");
      assert(await js("document.body.innerText.includes('Backup activity')"));
      async function capture(name) {
        await wait(400);
        if (process.argv.includes("--capture")) {
          const image = await wc.capturePage();
          fs.writeFileSync(
            path.resolve("dist/" + name + ".png"),
            image.resize({ width: 1000 }).toPNG(),
          );
        }
      }
      await capture("overview");
      await click("aside button:nth-of-type(6)");
      await click(".library .primary");
      await until("document.querySelector('input[name=name]')");
      await js(
        "document.querySelector('input[name=name]').value='Fixture';document.querySelector('.methods button:nth-child(2)').click()",
      );
      await click(".lang");
      assert(
        await js(
          "document.querySelector('input[name=name]').value==='Fixture'&&document.body.innerText.includes('Simpan di Keychain')",
        ),
      );
      await js(
        "document.querySelector('input[name=password]').value='fixture-pass';document.querySelector('form.connection').requestSubmit()",
      );
      await until(
        "document.querySelector('.library section')?.innerText.includes('Fixture')",
      );
      await click("aside button:nth-of-type(2)");
      await js(
        "let sel=document.querySelector('.connection select');sel.selectedIndex=1;sel.dispatchEvent(new Event('change',{bubbles:true}))",
      );
      await until(
        "!document.querySelector('.connection input[name=password]')",
      );
      await capture("profile");
      const { Server, utils } = require("ssh2");
      let authenticated = false;
      const ssh = new Server(
        { hostKeys: [utils.generateKeyPairSync("ed25519").private] },
        (client) =>
          client
            .on("error", () => {})
            .on("ready", () =>
              client.on("session", (accept) =>
                accept().on("exec", (accept) => {
                  const stream = accept();
                  stream.write("PGDMP-fixture");
                  stream.exit(0);
                  stream.end();
                }),
              ),
            )
            .on("authentication", (ctx) => {
              if (
                ctx.method === "password" &&
                ctx.password === "fixture-pass"
              ) {
                authenticated = true;
                ctx.accept();
              } else ctx.reject(["password"]);
            }),
      );
      await new Promise((resolve) => ssh.listen(0, "127.0.0.1", resolve));
      await js(
        `document.querySelectorAll('.connection input').forEach((el,i)=>{const value=['QA server','Test','127.0.0.1','${ssh.address().port}','operator'][i];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))})`,
      );
      await click(".connection button[type=submit]");
      await until("document.querySelector('main h1')?.innerText==='QA server'");
      assert(
        await js(
          "window.vault.call({op:'list'}).then(r=>r.value.identities.length===1&&!JSON.stringify(r).includes('fixture-pass'))",
        ),
      );

      for (const accept of [false, true]) {
        const opening = new Promise((resolve) =>
          app.once("browser-window-created", (_, w) => resolve(w)),
        );
        await click("main > button");
        const modal = await opening;
        if (!modal.isVisible())
          await new Promise((resolve) => modal.once("show", resolve));
        await wait(400);
        modal.focus();
        const check = (code) => modal.webContents.executeJavaScript(code);
        assert(
          await check(
            "document.querySelector('.digest code').innerText.startsWith('SHA256:') && !window.vault",
          ),
        );
        assert(!authenticated);
        if (process.argv.includes("--capture"))
          fs.writeFileSync(
            "dist/ssh.png",
            (await modal.webContents.capturePage()).toPNG(),
          );
        await check(
          accept
            ? "document.querySelector('footer .primary').click()"
            : "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
        ).catch(() => {});
        await until("!document.querySelector('main > button').disabled");
        assert.equal(authenticated, accept);
      }

      await js(
        "window.vault.call({op:'list'}).then(r=>window.vault.call({op:'service',service:{id:crypto.randomUUID(),profileId:r.value.profiles[0].id,name:'Demo',engine:'postgres',target:'demo',mode:'bare',container:'',dbUser:'postgres'}}))",
      );
      const refreshed = new Promise((r) => wc.once("did-finish-load", r));
      wc.reload();
      await refreshed;
      await until("document.querySelector('.overview')");
      await click("aside button:nth-of-type(5)");
      await click("main header button");
      await until("document.querySelector('.scheduleEditor')");
      await click(".scheduleEditor > button");
      await js(
        "const time=document.querySelectorAll('.scheduleEditor input[type=time]')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(time,'16:30');time.dispatchEvent(new Event('input',{bubbles:true}))",
      );
      await capture("schedule");
      await click(".scheduleEditor [type=submit]");
      await until(
        "document.querySelector('.scheduleSummary')?.innerText.includes('16:30')",
      );
      await click(".lang");
      const database = require("better-sqlite3")(
        path.join(dir, "vaultpull.db"),
      );
      database.prepare("UPDATE schedules SET nextAt=?").run(Date.now() - 60000);
      database.close();
      await until(
        "window.vault.call({op:'list'}).then(r=>r.value.schedules[0]?.status==='success' && r.value.runs[0]?.status==='success')",
      );
      ssh.close();
      const loaded = new Promise((r) => wc.once("did-finish-load", r));
      wc.reload();
      await loaded;
      await until(
        "document.documentElement.lang==='en' && document.querySelector('.overview')",
      );
      if (win.isMaximized()) win.unmaximize();
      await until("document.querySelector('[aria-label=Maximize]')");
      await click(".titlebar button:nth-last-child(2)");
      await until("window.vault.control('state')");
      await click(".titlebar button:nth-last-child(2)");
      await until("window.vault.control('state').then(x=>!x)");
      await click(".titlebar button:nth-last-child(3)");
      assert(win.isMinimized());
      win.restore();
      await click(".titlebar button:last-child");
      assert(!win.isVisible());
      await until("document.querySelector('.auth')");
      console.log("Desktop UI OK");
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require("../dist/main.cjs");
