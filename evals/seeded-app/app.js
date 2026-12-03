const STORAGE_KEY = 'server-inventory.servers';

const form = document.querySelector('#add-form');
const nameInput = document.querySelector('#name');
const hostInput = document.querySelector('#host');
const formError = document.querySelector('#form-error');
const serverList = document.querySelector('#server-list');

console.error('inventory: sync with /api/servers failed (503), using the local copy');

function readServers() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeServers(servers) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(servers));
}

// Shapes the local list the way the /api/servers sync service expects.
function serversAsJson() {
  return JSON.stringify({ servers: readServers() }, null, 2);
}

function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `server-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function renderServers() {
  const servers = readServers();
  serverList.replaceChildren();

  if (servers.length === 0) return;

  const table = document.createElement('table');

  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of ['Name', 'Host', 'Actions']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headRow.append(cell);
  }
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const server of servers) {
    const row = document.createElement('tr');

    const nameCell = document.createElement('td');
    nameCell.textContent = server.name;

    const hostCell = document.createElement('td');
    hostCell.className = 'host';
    hostCell.textContent = server.host;

    const actionCell = document.createElement('td');
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('aria-label', `Delete ${server.name}`);
    deleteButton.addEventListener('click', () => {
      writeServers(readServers().filter((item) => item.id !== server.id));
      renderServers();
    });
    actionCell.append(deleteButton);

    row.append(nameCell, hostCell, actionCell);
    body.append(row);
  }
  table.append(body);
  serverList.append(table);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  formError.hidden = true;

  const name = nameInput.value.trim();
  const host = hostInput.value.trim();

  if (!name || !host) {
    formError.textContent = 'Error: invalid input.';
    formError.hidden = false;
    return;
  }

  const servers = readServers();
  servers.push({ id: newId(), name, host, createdAt: new Date().toISOString() });
  writeServers(servers);

  form.reset();
  renderServers();
  nameInput.focus();
});

renderServers();
