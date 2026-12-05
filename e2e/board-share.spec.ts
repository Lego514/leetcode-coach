import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

// 白板共用：房間的伺服器（dsa-whiteboard 的 Cloudflare Worker）換成測試裡的假房間，
// 兩個瀏覽器（各自的本機資料）連到同一個假房間

interface Peer {
  id: string;
  name: string;
  color: string;
  viewer?: boolean;
}
interface El {
  id: string;
}
type Op = { k: 'put'; el: El } | { k: 'del'; id: string } | { k: 'steps'; steps: unknown[] };

/** 只能看的代碼：真的伺服器是房間代碼的雜湊，這裡固定一個就好 */
const VIEW_ID = 'v'.repeat(24);

/**
 * 跟真的伺服器一樣：照收到的順序套用修改，再傳給所有人（包含送的人）。
 * /view/… 連進來的人只能看：init 裡沒有只能看的代碼，送來的修改擋下來。
 * 擋下來或放不下（超過 maxElements 個元件，真的伺服器是 800）的修改退回，接著送一次 init 重新同步。
 * batches 記著收到的每一批修改的編號，看用戶端有沒有一直重送
 */
function fakeRoom(maxElements = 800) {
  let doc: { elements: El[]; steps?: unknown[] } = { elements: [] };
  let stored = false;
  let n = 0;
  const sockets = new Map<WebSocketRoute, Peer>();
  const batches: number[] = [];
  const send = (ws: WebSocketRoute, message: unknown) => ws.send(JSON.stringify(message));
  /** 套用一批修改後的內容（還沒存回房間） */
  const applied = (ops: Op[]) => {
    let elements = [...doc.elements];
    let steps = doc.steps;
    for (const op of ops) {
      if (op.k === 'put') {
        const i = elements.findIndex((el) => el.id === op.el.id);
        if (i >= 0) elements[i] = op.el;
        else elements.push(op.el);
      } else if (op.k === 'del') elements = elements.filter((el) => el.id !== op.id);
      else steps = op.steps.length > 0 ? op.steps : undefined;
    }
    return steps ? { elements, steps } : { elements };
  };
  const handler = (ws: WebSocketRoute) => {
    n += 1;
    const viewer = new URL(ws.url()).pathname.includes('/view/');
    const me: Peer = {
      id: `p${n}`,
      name: new URL(ws.url()).searchParams.get('name') ?? '',
      color: ['blue', 'red'][n % 2],
      ...(viewer && { viewer: true }),
    };
    const peers = [...sockets.values()];
    send(ws, { t: 'init', you: me, doc, empty: !stored && doc.elements.length === 0, peers, ...(!viewer && { viewId: VIEW_ID }) });
    for (const other of sockets.keys()) send(other, { t: 'join', peer: me });
    sockets.set(ws, me);
    const refuse = (batch: number, reason: 'read_only' | 'too_large') => {
      send(ws, { t: 'reject', batch, reason });
      const others = [...sockets].filter(([socket]) => socket !== ws).map(([, peer]) => peer);
      send(ws, { t: 'init', you: me, doc, empty: false, peers: others, ...(!viewer && { viewId: VIEW_ID }) });
    };
    ws.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.t === 'ops') batches.push(message.batch);
      if (message.t === 'ops' && viewer) {
        refuse(message.batch, 'read_only');
      } else if (message.t === 'ops') {
        const next = applied(message.ops);
        if (next.elements.length > maxElements) return refuse(message.batch, 'too_large');
        doc = next;
        stored = true;
        for (const socket of sockets.keys()) send(socket, { t: 'ops', from: me.id, batch: message.batch, ops: message.ops });
      } else if (message.t === 'cursor') {
        for (const socket of sockets.keys()) if (socket !== ws) send(socket, { t: 'cursor', from: me.id, at: message.at });
      } else if (message.t === 'rename') {
        // 改名字送給所有人，包含自己
        me.name = message.name;
        for (const socket of sockets.keys()) send(socket, { t: 'peer', peer: me });
      }
    });
    ws.onClose(() => {
      sockets.delete(ws);
      for (const socket of sockets.keys()) send(socket, { t: 'leave', id: me.id });
    });
  };
  return Object.assign(handler, { batches });
}

async function join(page: Page, name: string, room: (ws: WebSocketRoute) => void) {
  await page.routeWebSocket(/\/(room|view)\//, room);
  await page.addInitScript((n) => window.localStorage.setItem('leetcode-coach:collab-name', n), name);
  page.on('dialog', (dialog) => void dialog.accept());
}

const status = (page: Page) => page.locator('.board-save');

test('shares a whiteboard: both people edit it, and each keeps their own board', async ({ page: alice, browser, isMobile }) => {
  const room = fakeRoom();
  await join(alice, 'Alice', room);
  await alice.goto('/#/board/scratch');
  await alice.getByRole('button', { name: 'Array', exact: true }).click();

  // 按「共用」先看說明，按「建立連結」才開房間：網址多了房間，自己的白板放進房間
  await alice.getByRole('button', { name: 'Share' }).click();
  await alice.getByRole('dialog', { name: 'Share this board' }).getByRole('button', { name: 'Create link' }).click();
  await expect(alice).toHaveURL(/#\/board\/scratch\?room=[a-z0-9]{16}$/);
  // 建好之後房間選單打開、顯示連結；先關起來
  await expect(alice.getByRole('textbox', { name: 'Can edit' })).toHaveValue(alice.url());
  await alice.keyboard.press('Escape');
  await expect(status(alice)).toHaveText('1 person here');
  // 手機上那行小字換成連線狀態
  if (!isMobile) await expect(alice.getByRole('dialog', { name: 'Scratch whiteboard' })).toContainText('Shared whiteboard');

  // Bob 打開連結，看到同一張白板，加一個變數
  const context = await browser.newContext({ locale: 'en-US' });
  const bob = await context.newPage();
  await join(bob, 'Bob', room);
  await bob.goto(alice.url());
  await expect(bob.getByRole('group', { name: 'Array nums: 1, 2, 3, 4' })).toBeVisible();
  await expect(status(bob)).toHaveText('2 people here');
  await bob.getByRole('button', { name: 'Variable', exact: true }).click();
  await expect(alice.getByRole('group', { name: /^Variable / })).toBeVisible();

  // 點頭像看到兩個人
  await alice.getByRole('button', { name: /^Shared room/ }).click();
  const people = alice.getByRole('list', { name: 'Shared room' });
  await expect(people).toContainText('Alice (you)');
  await expect(people).toContainText('Bob');

  // Alice 離開：回到自己的白板，Bob 加的變數不會跑進來
  await alice.getByRole('button', { name: 'Leave' }).click();
  await expect(alice).not.toHaveURL(/room=/);
  await expect(alice.getByRole('group', { name: 'Array nums: 1, 2, 3, 4' })).toBeVisible();
  await expect(alice.getByRole('group', { name: /^Variable / })).toHaveCount(0);
  await expect(status(bob)).toHaveText('1 person here');

  // Bob 把共用的白板存一份，離開後自己的自由白板就是那張
  await bob.getByRole('button', { name: /^Shared room/ }).click();
  await bob.getByRole('button', { name: 'Save a copy to my board' }).click();
  await expect(bob.getByText('Saved to your whiteboard')).toBeVisible();
  await bob.getByRole('button', { name: /^Shared room/ }).click();
  await bob.getByRole('button', { name: 'Leave' }).click();
  await expect(bob.getByRole('group', { name: 'Array nums: 1, 2, 3, 4' })).toBeVisible();
  await expect(bob.getByRole('group', { name: /^Variable / })).toBeVisible();

  await context.close();
});

// 同一個瀏覽器開兩個分頁：名字存在同一份 localStorage，後來的分頁換一個沒人用的；
// 名字是在中文介面時取的，英文介面也用英文顯示（白板套件 0.1.26）
test('two tabs in one browser get different names, shown in the interface language', async ({ page: first, isMobile }) => {
  test.skip(isMobile, '兩個分頁的流程在桌機測過就好');
  const room = fakeRoom();
  await join(first, '勇敢烏龜', room);
  await first.goto('/#/board/scratch');
  await first.getByRole('button', { name: 'Share' }).click();
  await first.getByRole('dialog', { name: 'Share this board' }).getByRole('button', { name: 'Create link' }).click();
  await expect(first).toHaveURL(/room=[a-z0-9]{16}$/);
  await first.keyboard.press('Escape');

  const second = await first.context().newPage();
  await second.routeWebSocket(/\/(room|view)\//, room);
  await second.goto(first.url());
  await expect(status(second)).toHaveText('2 people here');

  await first.getByRole('button', { name: /^Shared room/ }).click();
  const people = first.getByRole('list', { name: 'Shared room' }).getByRole('listitem');
  await expect(people.first()).toContainText('Brave Turtle (you)');
  await expect(people).toHaveCount(2);
  const other = (await people.nth(1).innerText()).trim();
  expect(other).not.toBe('Brave Turtle');
  expect(other, 'no Chinese in an English interface').toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
});

// 只能看的連結（模擬面試的面試官）：?watch=…，看得到白板跟著動，但不能改，也不會動到自己的白板
test('a view-only link watches the shared board without editing it', async ({ page: alice, browser, isMobile }) => {
  test.skip(isMobile, '兩個人的流程在桌機測過就好');
  const room = fakeRoom();
  await join(alice, 'Alice', room);
  await alice.goto('/#/board/scratch');
  await alice.getByRole('button', { name: 'Array', exact: true }).click();
  await alice.getByRole('button', { name: 'Share' }).click();
  await alice.getByRole('dialog', { name: 'Share this board' }).getByRole('button', { name: 'Create link' }).click();
  await expect(status(alice)).toHaveText('1 person here');

  // 選單裡有兩個連結：能編輯的是網址，只能看的是 ?watch=…
  await expect(alice.getByRole('textbox', { name: 'Can edit' })).toHaveValue(alice.url());
  const viewField = alice.getByRole('textbox', { name: 'View only' });
  await expect(viewField).toHaveValue(new RegExp(`#/board/scratch\\?watch=${VIEW_ID}$`));
  const viewLink = await viewField.inputValue();
  await alice.keyboard.press('Escape');

  // Bob 自己的自由白板上有一個變數
  const context = await browser.newContext({ locale: 'en-US' });
  const bob = await context.newPage();
  await join(bob, 'Bob', room);
  await bob.goto('/#/board/scratch');
  await bob.getByRole('button', { name: 'Variable', exact: true }).click();
  await expect(bob.getByRole('group', { name: /^Variable / })).toBeVisible();

  // 用只能看的連結進來：看得到 Alice 的白板，沒有元件庫，也加不了東西
  await bob.goto(viewLink);
  const array = bob.getByRole('group', { name: 'Array nums: 1, 2, 3, 4' });
  await expect(array).toBeVisible();
  await expect(status(bob)).toHaveText('View only · 2 people here');
  await expect(bob.getByRole('complementary', { name: 'Elements' })).toHaveCount(0);
  await expect(bob.getByRole('group', { name: /^Variable / })).toHaveCount(0);

  // Alice 改的 Bob 馬上看到；Alice 那邊寫著 Bob 只能看
  await alice.getByRole('group', { name: /^Array nums/ }).dblclick();
  await alice.getByRole('textbox', { name: 'Cell 0' }).fill('7');
  await alice.keyboard.press('Enter');
  await expect(bob.getByRole('group', { name: 'Array nums: 7, 2, 3, 4' })).toBeVisible();
  await alice.getByRole('button', { name: /^Shared room/ }).click();
  await expect(alice.getByRole('list', { name: 'Shared room' }).getByRole('listitem').filter({ hasText: 'Bob' })).toContainText('view only');

  // Bob 離開：回到自己的白板，變數還在，Alice 的陣列沒有跑進來
  await bob.getByRole('button', { name: /^Shared room/ }).click();
  // 只能看的人複製到的也是只能看的連結
  await expect(bob.getByRole('textbox', { name: 'Link to this room' })).toHaveValue(viewLink);
  await bob.getByRole('button', { name: 'Leave' }).click();
  await expect(bob).not.toHaveURL(/watch=/);
  await expect(bob.getByRole('group', { name: /^Variable / })).toBeVisible();
  await expect(bob.getByRole('group', { name: /^Array nums/ })).toHaveCount(0);

  await context.close();
});

// 房間放不下的修改（真的伺服器是 800 個元件，這裡設成 1 個）：退回一次、換回房間的內容、標題列說為什麼。
// 0.1.26 以前會在退回、重新同步、重送之間一直繞，畫面上什麼都沒說（白板套件 0.1.27）
test('a change the shared room refuses is undone once, and the header says why', async ({ page: alice, isMobile }) => {
  test.skip(isMobile, '共用的流程在桌機測過就好；手機上的提示在白板套件的 e2e 測');
  const room = fakeRoom(1);
  await join(alice, 'Alice', room);
  await alice.goto('/#/board/scratch');
  await alice.getByRole('button', { name: 'Array', exact: true }).click();
  await alice.getByRole('button', { name: 'Share' }).click();
  await alice.getByRole('dialog', { name: 'Share this board' }).getByRole('button', { name: 'Create link' }).click();
  await expect(alice.getByRole('textbox', { name: 'Can edit' })).toHaveValue(alice.url());
  await alice.keyboard.press('Escape');
  await expect(status(alice)).toHaveText('1 person here');

  // 第二個元件放不下：變數退回，標題列說為什麼
  await alice.getByRole('button', { name: 'Variable', exact: true }).click();
  await expect(status(alice)).toHaveText('Board too big to share, so your last change was undone');
  await expect(alice.getByRole('group', { name: /^Variable / })).toHaveCount(0);

  // 改陣列：房間接受，提示消失。房間只收到放進房間、加變數、改陣列這三批，被退回的沒有重送
  await alice.getByRole('group', { name: /^Array nums/ }).dblclick();
  await alice.getByRole('textbox', { name: 'Cell 0' }).fill('7');
  await alice.keyboard.press('Enter');
  await expect(alice.getByRole('group', { name: 'Array nums: 7, 2, 3, 4' })).toBeVisible();
  await expect(status(alice)).toHaveText('1 person here');
  expect(room.batches).toEqual([1, 2, 3]);
});
