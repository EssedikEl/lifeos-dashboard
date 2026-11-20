// js/tasks.js

function renderTasks() {
  if (!state) return;

  // Sécurité d'initialisation des schémas de données
  if (!state.todos) state.todos = [];
  if (!state.birthdays) state.birthdays = [];

  renderTodoList();
  renderBirthdayList();
}

// 1. TODOS
async function addTodoItem() {
  const type = document.getElementById('todo-type').value;
  const title = document.getElementById('todo-title').value.trim();
  const date = document.getElementById('todo-date').value;
  const time = document.getElementById('todo-time').value || '—';

  if (!title || !date) return alert('Please enter at least a Title and a Due Date');

  const newItem = { id: Date.now(), type, title, date, time, done: false };

  // Save to DB
  const { error } = await window.sbClient.from('todos').insert({
    id: newItem.id, user_id: window.currentUserId, type, title, date, time, done: false
  });
  if (error) return alert("Error saving task: " + error.message);

  state.todos.push(newItem);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  document.getElementById('todo-title').value = '';
  document.getElementById('todo-time').value = '';
}

function renderTodoList() {
  const tbody = document.getElementById('todo-list-tbody');
  if (!tbody) return;

  // Tri : Les tâches non complétées d'abord, classées chronologiquement par date d'échéance
  const list = [...state.todos].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return a.date.localeCompare(b.date);
  });

  tbody.innerHTML = list.map(item => `
    <tr style="opacity: ${item.done ? '0.5' : '1'}; text-decoration: ${item.done ? 'line-through' : 'none'}">
      <td>
        <input type="checkbox" class="sub-check" style="width:16px; height:16px; cursor:pointer;" 
               ${item.done ? 'checked' : ''} onclick="toggleTodoDone(${item.id})">
      </td>
      <td>
        <span class="badge ${item.type === 'Meeting' ? 'badge-purple' : 'badge-blue'}" style="${item.type === 'Meeting' ? 'background:#1f0030; color:#d8b4fe; border:1px solid #a78bfa' : ''}">
          ${item.type}
        </span>
      </td>
      <td style="color:var(--text); font-weight:500;">${escapeHtml(item.title)}</td>
      <td style="font-family:var(--font-mono);">${item.date}</td>
      <td style="font-family:var(--font-mono);">${item.time}</td>
      <td>
        <div class="flex gap4">
          ${!item.done ? `<button class="btn btn-sm btn-icon" style="background:var(--bg3); border:1px solid var(--border);" onclick="rescheduleTodoItem(${item.id})" title="Reporter à demain">📅</button>` : ''}
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteTodoItem(${item.id})">✕</button>
        </div>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text3)">Aucune tâche ou réunion active</td></tr>';
}

async function toggleTodoDone(id) {
  const item = state.todos.find(t => t.id === id);
  if (item) {
    item.done = !item.done;
    await window.sbClient.from('todos').update({ done: item.done }).eq('id', id);
    
    save();
    if (typeof renderActivePage === 'function') renderActivePage();
  }
}

async function deleteTodoItem(id) {
  const { error } = await window.sbClient.from('todos').delete().eq('id', id);
  if (error) return alert("Error deleting task");
  
  state.todos = state.todos.filter(t => t.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}

// 2. BIRTHDAYS
async function addBirthdayItem() {
  const name = document.getElementById('bday-name').value.trim();
  const date = document.getElementById('bday-date').value;

  if (!name || !date) return alert('Please provide your Friend\'s Name and Birth Date');

  const newBday = { id: Date.now(), name, date };

  const { error } = await window.sbClient.from('birthdays').insert({
    id: newBday.id, user_id: window.currentUserId, name, date
  });
  if (error) return alert("Error saving birthday: " + error.message);

  state.birthdays.push(newBday);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();

  document.getElementById('bday-name').value = '';
  document.getElementById('bday-date').value = '';
}

function renderBirthdayList() {
  const tbody = document.getElementById('birthday-list-tbody');
  if (!tbody) return;

  const today = new Date();
  today.setHours(0,0,0,0);

  // Tri dynamique : afficher les anniversaires les plus proches en premier (indépendamment de l'année de naissance)
  const sortedBirthdays = [...state.birthdays].sort((a, b) => {
    const daysA = getDaysUntilBirthday(a.date, today);
    const daysB = getDaysUntilBirthday(b.date, today);
    return daysA - daysB;
  });

  tbody.innerHTML = sortedBirthdays.map(b => {
    const daysLeft = getDaysUntilBirthday(b.date, today);
    let statusBadge = '';

    if (daysLeft === 0) {
      statusBadge = `<span class="badge badge-green">🎉 TODAY !</span>`;
    } else if (daysLeft <= 7) {
      statusBadge = `<span class="badge badge-amber">⚠️ Next week (${daysLeft} days)</span>`;
    } else {
      statusBadge = `<span class="text-muted" style="font-size:12px;">In ${daysLeft} days</span>`;
    }

    return `
      <tr>
        <td style="color:var(--text); font-weight:500;">${escapeHtml(b.name)}</td>
        <td style="font-family:var(--font-mono);">${b.date}</td>
        <td>${statusBadge}</td>
        <td>
          <button class="btn btn-sm btn-icon btn-red" onclick="deleteBirthdayItem(${b.id})">✕</button>
        </td>
      </tr>
    `;
  }).join('') || '<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text3)">No birthdays logged yet</td></tr>';
}

function getDaysUntilBirthday(birthDateStr, today) {
  const birthDate = new Date(birthDateStr);
  const currentYear = today.getFullYear();
  
  // On crée l'anniversaire pour cette année
  let nextBday = new Date(currentYear, birthDate.getMonth(), birthDate.getDate());
  
  // Si la date est déjà passée cette année, on calcule par rapport à l'année prochaine
  if (nextBday < today) {
    nextBday.setFullYear(currentYear + 1);
  }
  
  const diffTime = nextBday - today;
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

async function rescheduleTodoItem(id) {
  const item = state.todos.find(t => t.id === id);
  if (!item) return;

  // On calcule le lendemain de la date de la tâche, et non le lendemain d'aujourd'hui
  const taskDate = new Date(item.date + 'T12:00:00'); // On fixe à midi pour éviter les bugs de fuseau horaire
  taskDate.setDate(taskDate.getDate() + 1);
  
  // On reformate la date en YYYY-MM-DD
  const yyyy = taskDate.getFullYear();
  const mm = String(taskDate.getMonth() + 1).padStart(2, '0');
  const dd = String(taskDate.getDate()).padStart(2, '0');
  const nextDayIso = `${yyyy}-${mm}-${dd}`;

  if (!confirm(`Reporter "${item.title}" au ${nextDayIso} ?`)) return;

  // Mettre à jour dans Supabase
  const { error } = await window.sbClient.from('todos').update({ date: nextDayIso }).eq('id', id);
  if (error) return alert("Erreur lors du report de la tâche : " + error.message);

  // Mettre à jour l'état local
  item.date = nextDayIso;

  save();
  if (typeof renderActivePage === 'function') renderActivePage();
  if (typeof showToast === 'function') showToast(`✅ Tâche reportée au ${nextDayIso}`, "success");
}

async function deleteBirthdayItem(id) {
  if (!confirm('Remove this friend\'s birthday entry?')) return;
  
  const { error } = await window.sbClient.from('birthdays').delete().eq('id', id);
  if (error) return alert("Error deleting birthday");

  state.birthdays = state.birthdays.filter(b => b.id !== id);
  save();
  if (typeof renderActivePage === 'function') renderActivePage();
}