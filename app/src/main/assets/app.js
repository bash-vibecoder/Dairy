(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const STORAGE_KEY = 'diary-offline-v1';
  const SAVE_LOG_MINUTES = 5;
  const FINISHED_TASK_EDIT_MS = 5 * 60 * 1000;
  const MONTHS = ['Farvardin','Ordibehesht','Khordad','Tir','Mordad','Shahrivar','Mehr','Aban','Azar','Dey','Bahman','Esfand'];
  const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  const defaults = {dark:false, use24Hour:true};
  let settings = {...defaults};
  let entries = {};
  let todolist = emptyTodolist();
  let tasksChanged = false;
  let taskLockTimer = 0;
  let selectedKey = '';
  let selectedSection = 'diary';
  let todayKey = '';
  let loading = true;
  let restored = false;
  let persistTimer = 0;
  let typingTimer = 0;
  let pendingSaveLine = null;
  let clockTimer = 0;
  let toastTimer = 0;
  let calendarCursor = new Date();
  let dialogResolve = null;
  let autosaveLogKey = '';
  let autosaveLogSection = 'diary';
  let importTransfer = null;
  let addedWordsTimer = 0;
  let requestCounter = 0;
  const pending = new Map();

  const pad = n => String(n).padStart(2, '0');
  function dateKey(date) { return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }
  function fromKey(key) { const [y,m,d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12, 0, 0, 0); }
  function addDays(key, amount) { const date = fromKey(key); date.setDate(date.getDate() + amount); return dateKey(date); }
  function sameDay(a,b) { return dateKey(a) === dateKey(b); }
  function relativeDayLabel(key) {
    const [year,month,day]=key.split('-').map(Number);
    const [todayYear,todayMonth,todayDay]=todayKey.split('-').map(Number);
    const offset=Math.round((Date.UTC(year,month-1,day)-Date.UTC(todayYear,todayMonth-1,todayDay))/86400000);
    if(!offset)return 'Today';
    const days=Math.abs(offset);
    const amount=days+' '+(days===1?'day':'days');
    return offset>0?amount+' from today':amount+' before today';
  }
  function isLocked(key) { return key < todayKey; }
  function isTaskSection(section=selectedSection) { return section === 'todolist' || section === 'finished'; }
  function sectionIsLocked(key=selectedKey, section=selectedSection) {
    if (isTaskSection(section)) return false;
    return section === 'diary' ? key !== todayKey : key < todayKey;
  }
  function nowTime(date = new Date()) {
    return new Intl.DateTimeFormat(undefined, {hour:'2-digit', minute:'2-digit', hour12:!settings.use24Hour}).format(date);
  }
  function shortDate(date) {
    return new Intl.DateTimeFormat(undefined, {weekday:'short', month:'short', day:'numeric'}).format(date);
  }
  function longDate(date) {
    return new Intl.DateTimeFormat(undefined, {weekday:'long', month:'long', day:'numeric'}).format(date);
  }
  function isoNow() { return new Date().toISOString(); }

  // Integer-only conversion from the device's Gregorian date to the Solar Hijri calendar.
  function gregorianToJalali(gy, gm, gd) {
    const gdm = [0,31,59,90,120,151,181,212,243,273,304,334];
    const gy2 = gm > 2 ? gy + 1 : gy;
    let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
    let jy = -1595 + 33 * Math.floor(days / 12053);
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
    const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return {year:jy, month:jm, day:jd, monthName:MONTHS[jm - 1]};
  }
  function jalaliForKey(key) { const d = fromKey(key); return gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  function jalaliLabel(key) { const j = jalaliForKey(key); return j.day + ' ' + j.monthName + ' ' + j.year; }

  function native(type, payload = {}, requestId = '') {
    if (window.ADiaryTNative) return window.ADiaryTNative.dispatch(JSON.stringify({type, payload, requestId}));
    else if (type === 'ready') setTimeout(() => bootstrap(loadLocal()), 0);
  }
  function showToast(text, duration = 3000) {
    $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').hidden = true, duration);
  }
  function saveLocal(state) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {} }
  function loadLocal() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch (_) { return {}; } }
  function stateSnapshot() {
    const copy = {};
    for (const [key, entry] of Object.entries(entries)) copy[key] = {...entry,notes:{...entry.notes}};
    return {version:6, settings, selectedKey, selectedSection, entries:copy,
      todolist:{...todolist,tasks:todolist.tasks.map(task=>({...task}))}};
  }
  function persistNow() {
    clearTimeout(persistTimer);
    if (!restored) return;
    const state = stateSnapshot();
    saveLocal(state);
    native('persist', state);
  }
  function schedulePersist() { clearTimeout(persistTimer); persistTimer = setTimeout(persistNow, 450); }
  function flushSession() {
    clearTimeout(typingTimer);
    if (selectedKey && $('editor')) {
      commitCurrent();
      if (!sectionIsLocked()) {
        const saved = !!activeRecord().savedAt;
        $('saveState').className = saved ? 'save-state saved' : 'save-state';
        $('saveState').innerHTML = '<i class="status-dot"></i><span>' + (saved ? 'Saved' : 'Ready') + '</span>';
      }
    }
    persistNow();
  }

  function getEntry(key) {
    if (!entries[key] || typeof entries[key] !== 'object') entries[key] = {key, text:'', savedAt:'', updatedAt:'', saveLog:[], notes:{text:'',savedAt:'',updatedAt:'',saveLog:[]}};
    if (!entries[key].notes || typeof entries[key].notes !== 'object') entries[key].notes = {text:'',savedAt:'',updatedAt:'',saveLog:[]};
    if (typeof entries[key].notes.text !== 'string') entries[key].notes.text = '';
    if (!Array.isArray(entries[key].notes.saveLog)) entries[key].notes.saveLog = [];
    entries[key].notes.savedAt = validTimestamp(entries[key].notes.savedAt) ? entries[key].notes.savedAt : '';
    entries[key].notes.updatedAt = validTimestamp(entries[key].notes.updatedAt) ? entries[key].notes.updatedAt : entries[key].notes.savedAt;
    entries[key].notes.saveLog = normalizeSaveLog(entries[key].notes.saveLog);
    return entries[key];
  }
  function activeRecord(key=selectedKey, section=selectedSection) {
    if (isTaskSection(section)) return todolist;
    const entry=getEntry(key);
    return section === 'notes' ? entry.notes : entry;
  }
  function validTimestamp(value) { return typeof value === 'string' && Number.isFinite(Date.parse(value)); }
  function emptyTodolist() { return {tasks:[],text:'',savedAt:'',updatedAt:'',saveLog:[]}; }
  function taskText(tasks=todolist.tasks) { return tasks.map(task => task.text).join('\n'); }
  function normalizeTodolist(value, strict=false) {
    if (value === undefined) return emptyTodolist();
    if (!value || typeof value !== 'object' || !Array.isArray(value.tasks)) {
      if (strict) throw new Error('The backup contains an invalid task list.');
      return emptyTodolist();
    }
    const tasks=[],ids=new Set();
    for (const task of value.tasks) {
      if (!task || typeof task.id !== 'string' || !task.id || ids.has(task.id) || typeof task.text !== 'string' ||
          (task.completedAt && !validTimestamp(task.completedAt)) || (task.lockedAt && !validTimestamp(task.lockedAt))) {
        if (strict) throw new Error('The backup contains an invalid task.');
        continue;
      }
      ids.add(task.id);
      tasks.push({id:task.id,text:task.text,createdAt:validTimestamp(task.createdAt)?task.createdAt:'',
        updatedAt:validTimestamp(task.updatedAt)?task.updatedAt:'',completedAt:task.completedAt || '',
        lockedAt:task.completedAt && taskIsLocked(task) ? task.lockedAt || taskLockDeadline(task) : ''});
    }
    const savedAt=validTimestamp(value.savedAt)?value.savedAt:'';
    return {tasks,text:taskText(tasks),savedAt,updatedAt:validTimestamp(value.updatedAt)?value.updatedAt:savedAt,
      saveLog:Array.isArray(value.saveLog)?normalizeSaveLog(value.saveLog):[]};
  }
  function localSaveBlockKey(value) {
    const date = new Date(value);
    return [date.getFullYear(),date.getMonth(),date.getDate(),date.getHours(),Math.floor(date.getMinutes()/SAVE_LOG_MINUTES)].join(':');
  }
  function saveBlockLabel(value) {
    const start = new Date(value);
    start.setMinutes(Math.floor(start.getMinutes()/SAVE_LOG_MINUTES)*SAVE_LOG_MINUTES,0,0);
    const end = new Date(start);
    end.setMinutes(start.getMinutes()+SAVE_LOG_MINUTES-1);
    return nowTime(start) + '–' + nowTime(end);
  }
  function normalizeSaveLog(log) {
    const result = [];
    for (const item of log) {
      if (!item || !validTimestamp(item.at)) continue;
      const source = item.source === 'legacy' ? 'legacy' : 'autosave';
      const count = source === 'autosave' && Number.isSafeInteger(item.count) && item.count > 0 ? item.count : 1;
      const additions = Array.isArray(item.additions) ? item.additions.filter(addition => addition && Number.isSafeInteger(addition.line) && addition.line > 0 && Array.isArray(addition.words)).map(addition => ({line:addition.line,words:addition.words.filter(word => typeof word === 'string' && word.length > 0),anchors:Array.isArray(addition.anchors)?addition.anchors.filter(anchor=>anchor&&typeof anchor.word==='string'&&Number.isSafeInteger(anchor.line)&&Array.isArray(anchor.before)&&Array.isArray(anchor.after)).map(anchor=>({word:anchor.word,line:anchor.line,before:anchor.before.slice(-2),after:anchor.after.slice(0,2)})):[]})).filter(addition => addition.words.length) : [];
      const normalized = {at:item.at, source, line:Number.isSafeInteger(item.line) && item.line > 0 ? item.line : null, count,
        changesKnown:item.changesKnown === true, additions};
      const previous = result[result.length - 1];
      if (source === 'autosave' && previous?.source === 'autosave' && localSaveBlockKey(previous.at) === localSaveBlockKey(item.at)) {
        previous.at = item.at;
        previous.line = normalized.line || previous.line;
        previous.count += count;
        previous.changesKnown = previous.changesKnown && normalized.changesKnown;
        previous.additions.push(...additions);
      } else result.push(normalized);
    }
    return result;
  }
  function migrateDocuments(state) {
    const result = {};
    if (state && state.entries && typeof state.entries === 'object') {
      for (const [key, value] of Object.entries(state.entries)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object') continue;
        const savedAt = validTimestamp(value.savedAt) ? value.savedAt : validTimestamp(value.updatedAt) ? value.updatedAt : '';
        const saveLog = Array.isArray(value.saveLog) ? normalizeSaveLog(value.saveLog) : [];
        if (!saveLog.length && savedAt) saveLog.push({at:savedAt, source:'legacy', line:null, count:1});
        const noteValue=value.notes && typeof value.notes === 'object' ? value.notes : {};
        const noteSavedAt=validTimestamp(noteValue.savedAt)?noteValue.savedAt:'';
        let noteSaveLog=Array.isArray(noteValue.saveLog)?normalizeSaveLog(noteValue.saveLog):[];
        if(!noteSaveLog.length&&noteSavedAt)noteSaveLog.push({at:noteSavedAt,source:'legacy',line:null,count:1});
        result[key] = {key, text:typeof value.text === 'string' ? value.text : '', savedAt,
          updatedAt:validTimestamp(value.updatedAt) ? value.updatedAt : savedAt, saveLog,
          notes:{text:typeof noteValue.text==='string'?noteValue.text:'',savedAt:noteSavedAt,
            updatedAt:validTimestamp(noteValue.updatedAt)?noteValue.updatedAt:noteSavedAt,saveLog:noteSaveLog}};
      }
    }
    // A workspace saved by the reference editor can still be opened as a diary.
    if (!Object.keys(result).length && Array.isArray(state && state.documents)) {
      for (const doc of state.documents) {
        const match = String(doc.name || '').match(/(\d{4}-\d{2}-\d{2})/);
        if (match) result[match[1]] = {key:match[1], text:doc.text || '', savedAt:'', updatedAt:'', saveLog:[],notes:{text:'',savedAt:'',updatedAt:'',saveLog:[]}};
      }
    }
    return result;
  }
  function bootstrap(state) {
    if (restored) return;
    const now = new Date(); todayKey = dateKey(now);
    settings = {...defaults, ...(state && state.settings || {})};
    settings.use24Hour = settings.use24Hour !== false;
    entries = migrateDocuments(state || {});
    todolist = normalizeTodolist(state?.todolist);
    // The current entry is created on first launch; older entries are permanently read-only.
    getEntry(todayKey);
    selectedKey = state && state.selectedKey === todayKey ? state.selectedKey : todayKey;
    selectedSection = selectedKey === todayKey && state?.selectedSection === 'notes' ? 'notes' : 'diary';
    if (isTaskSection(state?.selectedSection)) selectedSection = state.selectedSection;
    for (const key of Object.keys(entries)) if (isLocked(key)) entries[key].locked = true;
    restored = true; loading = false;
    applyTheme(); renderDate(); renderClock(); schedulePersist();
  }

  function applyTheme() {
    document.body.classList.toggle('dark', !!settings.dark);
    native('theme', {dark:!!settings.dark});
    updateMenuPreferences();
  }
  function updateMenuPreferences() {
    $('menuDarkMode').setAttribute('aria-pressed', String(!!settings.dark));
    $('darkModeValue').textContent = settings.dark ? 'On' : 'Off';
    $('clockFormatValue').textContent = settings.use24Hour ? '24-hour' : '12-hour';
  }
  function updateNavigation() {
    const calendarOpen = !$('calendarPage').hidden;
    $('bottomToday').classList.toggle('active', !calendarOpen && selectedKey === todayKey);
    $('bottomCalendar').classList.toggle('active', calendarOpen);
    for (const id of ['bottomToday', 'bottomCalendar']) {
      if ($(id).classList.contains('active')) $(id).setAttribute('aria-current', 'page');
      else $(id).removeAttribute('aria-current');
    }
  }
  function currentEntry() { return getEntry(selectedKey); }
  function editorLine() {
    if (isTaskSection()) {
      const input=document.activeElement, id=input?.closest('.task-row')?.dataset.taskId;
      let line=1;
      for (const task of todolist.tasks) {
        if (task.id === id) return line + task.text.slice(0,input.selectionEnd).split('\n').length - 1;
        line+=task.text.split('\n').length;
      }
      return line;
    }
    return $('editor').value.slice(0, $('editor').selectionEnd).split('\n').length;
  }
  function wordTokens(value) {
    const tokens = [], expression = /[\p{L}\p{M}\p{N}_]+/gu;
    let match, line = 1, consumed = 0;
    while ((match = expression.exec(value))) {
      const prefix = value.slice(consumed,match.index);
      for (let i=0;i<prefix.length;i++) if (prefix.charCodeAt(i)===10) line++;
      tokens.push({word:match[0],line,start:match.index,end:match.index+match[0].length}); consumed=match.index+match[0].length;
    }
    return tokens.map((token,index)=>({...token,before:tokens.slice(Math.max(0,index-2),index).map(item=>item.word),after:tokens.slice(index+1,index+3).map(item=>item.word)}));
  }
  function wordChanges(previous, next) {
    const oldTokens=wordTokens(previous), newTokens=wordTokens(next);
    let start=0;
    while(start<oldTokens.length && start<newTokens.length && oldTokens[start].word===newTokens[start].word) start++;
    let oldEnd=oldTokens.length,newEnd=newTokens.length;
    while(oldEnd>start && newEnd>start && oldTokens[oldEnd-1].word===newTokens[newEnd-1].word) { oldEnd--;newEnd--; }
    const a=oldTokens.slice(start,oldEnd),b=newTokens.slice(start,newEnd);
    if(!b.length)return {added:[],removed:a};
    if(!a.length)return {added:b,removed:[]};
    const oldCounts=new Map();for(const token of a)oldCounts.set(token.word,(oldCounts.get(token.word)||0)+1);
    const frequencyFallback=()=>{
      const left=new Map(oldCounts),added=[];
      for(const token of b){const count=left.get(token.word)||0;if(count)left.set(token.word,count-1);else added.push(token);}
      const right=new Map();for(const token of b)right.set(token.word,(right.get(token.word)||0)+1);
      const removed=[];for(const token of a){const count=right.get(token.word)||0;if(count)right.set(token.word,count-1);else removed.push(token);}
      return {added,removed};
    };
    const furthest=new Map([[1,0]]),trace=[],limit=Math.min(a.length+b.length,512);
    for(let distance=0;distance<=limit;distance++){
      trace.push(new Map(furthest));
      for(let diagonal=-distance;diagonal<=distance;diagonal+=2){
        let x;
        if(diagonal===-distance || (diagonal!==distance && (furthest.get(diagonal-1)??-Infinity)<(furthest.get(diagonal+1)??-Infinity)))x=furthest.get(diagonal+1)||0;
        else x=(furthest.get(diagonal-1)||0)+1;
        let y=x-diagonal;
        while(x<a.length&&y<b.length&&a[x].word===b[y].word){x++;y++;}
        furthest.set(diagonal,x);
        if(x<a.length||y<b.length)continue;
        const added=[],removed=[];
        for(let step=distance;step>0;step--){
          const before=trace[step],k=x-y;
          const previousK=(k===-step || (k!==step&&(before.get(k-1)??-Infinity)<(before.get(k+1)??-Infinity)))?k+1:k-1;
          const previousX=before.get(previousK)??0,previousY=previousX-previousK;
          while(x>previousX&&y>previousY){x--;y--;}
          if(x===previousX){y--;added.push(b[y]);}else{x--;removed.push(a[x]);}
        }
        return {added:added.reverse(),removed:removed.reverse()};
      }
    }
    return frequencyFallback();
  }
  function appendAddedWords(target, words) {
    for(const item of words){
      let group=target[target.length-1];
      if(!group||group.line!==item.line){group={line:item.line,words:[],anchors:[]};target.push(group);}
      group.words.push(item.word);
      group.anchors.push({word:item.word,line:item.line,before:item.before,after:item.after});
    }
  }
  function removeAddedWords(target, words) {
    for(const deleted of words){
      let candidate=null,bestScore=-1;
      for(let groupIndex=0;groupIndex<target.length;groupIndex++){
        const group=target[groupIndex];
        for(let anchorIndex=0;anchorIndex<group.anchors.length;anchorIndex++){
          const anchor=group.anchors[anchorIndex];if(anchor.word!==deleted.word)continue;
          let score=0;
          for(let i=1;i<=deleted.before.length;i++)if(anchor.before[anchor.before.length-i]===deleted.before[deleted.before.length-i])score+=3;
          for(let i=0;i<deleted.after.length;i++)if(anchor.after[i]===deleted.after[i])score+=3;
          if(anchor.line===deleted.line)score++;
          if(score>bestScore){candidate={groupIndex,anchorIndex};bestScore=score;}
        }
      }
      if(!candidate)continue;
      const group=target[candidate.groupIndex];group.anchors.splice(candidate.anchorIndex,1);
      group.words=group.anchors.map(anchor=>anchor.word);
      if(!group.anchors.length)target.splice(candidate.groupIndex,1);
    }
  }
  function commitCurrent() {
    if (!restored || sectionIsLocked() || !$('editor')) { pendingSaveLine = null; return false; }
    const entry = activeRecord();
    const text = isTaskSection() ? taskText() : $('editor').value;
    if (entry.text === text && !(isTaskSection() && tasksChanged)) { pendingSaveLine = null; return false; }
    const at = isoNow(), changes = wordChanges(entry.text,text);
    entry.text = text; entry.updatedAt = at; entry.savedAt = at;
    if (isTaskSection()) tasksChanged = false;
    const line = pendingSaveLine || editorLine();
    const latest = entry.saveLog[entry.saveLog.length - 1];
    if (latest?.source === 'autosave' && localSaveBlockKey(latest.at) === localSaveBlockKey(at)) {
      latest.at = at; latest.line = line; latest.count = (latest.count || 1) + 1;
      removeAddedWords(latest.additions,changes.removed);
      appendAddedWords(latest.additions,changes.added);
    } else {
      const log={at,source:'autosave',line,count:1,changesKnown:true,additions:[]};
      appendAddedWords(log.additions,changes.added);entry.saveLog.push(log);
    }
    pendingSaveLine = null;
    updateSavedAt(entry); refreshAutosaveLog();
    return true;
  }
  function scheduleAutosave() {
    if (sectionIsLocked()) return;
    pendingSaveLine = editorLine();
    clearTimeout(typingTimer);
    const state = $('saveState'); state.className = 'save-state saving'; state.innerHTML = '<i class="status-dot"></i><span>Typing…</span>';
    typingTimer = setTimeout(flushSession, 900);
  }
  function updateLineNumbers() {
    const lines = Math.max(1, $('editor').value.split('\n').length);
    $('lineNumbers').textContent = Array.from({length:lines}, (_,i) => i + 1).join('\n');
    $('lineNumbers').scrollTop = $('editor').scrollTop;
  }
  function updateMeta() {
    if (isTaskSection()) {
      const tasks=visibleTasks(),text=taskText(tasks),words=text.trim()?text.trim().split(/\s+/).length:0;
      $('entryMeta').textContent=tasks.length+' task'+(tasks.length===1?'':'s')+' · '+words+' word'+(words===1?'':'s');
      return;
    }
    const text = $('editor').value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    $('entryMeta').textContent = words + ' word' + (words === 1 ? '' : 's') + ' · ' + text.length.toLocaleString() + ' character' + (text.length === 1 ? '' : 's');
  }
  function updateSavedAt(entry) {
    $('savedAt').textContent = entry.savedAt ? 'Saved at ' + nowTime(new Date(entry.savedAt)) : 'Not saved yet';
    const label=isTaskSection() ? 'task list' : selectedSection === 'notes' ? 'notes' : 'diary';
    $('savedAt').title='Show autosave times for these '+label;
    $('savedAt').setAttribute('aria-label', 'Show autosave times for ' + label + (isTaskSection() ? '' : ' on ' + longDate(fromKey(selectedKey))) + '. ' + $('savedAt').textContent);
  }
  function visibleTasks() { return todolist.tasks.filter(task => !!task.completedAt === (selectedSection === 'finished')); }
  function sizeTaskInput(input) { input.style.height='0px';input.style.height=input.scrollHeight+'px'; }
  function taskLockDeadline(task) { return new Date(Date.parse(task.completedAt)+FINISHED_TASK_EDIT_MS).toISOString(); }
  function taskIsLocked(task) {
    return !!task.completedAt && (!!task.lockedAt || Date.now() >= Date.parse(task.completedAt)+FINISHED_TASK_EDIT_MS);
  }
  function taskCompletionTime(value) {
    return new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:!settings.use24Hour}).format(new Date(value));
  }
  function taskDateTime(value) {
    const date=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(value));
    return date+' · '+taskCompletionTime(value);
  }
  function taskCheckboxLabel(task) {
    return (taskIsLocked(task) ? 'Finished task, locked: ' : task.completedAt ? 'Reopen task: ' : 'Finish task: ') + (task.text.trim() || 'Untitled task');
  }
  function updateTaskLockControls() {
    if (!isTaskSection()) return;
    const tasks=new Map(todolist.tasks.map(task=>[task.id,task]));
    for (const row of $('taskList').children) {
      const task=tasks.get(row.dataset.taskId),locked=taskIsLocked(task);
      row.classList.toggle('task-locked',locked);
      row.querySelector('.task-text').readOnly=locked;
      const checkbox=row.querySelector('.task-checkbox');
      checkbox.disabled=locked;checkbox.checked=!!task.completedAt;
      checkbox.setAttribute('aria-label',taskCheckboxLabel(task));
      const added=row.querySelector('.task-added-time');
      if (validTimestamp(task.createdAt)) {
        added.dateTime=task.createdAt;added.textContent='Added '+taskDateTime(task.createdAt);
      } else added.textContent='Added time unavailable';
      if (!task.completedAt) continue;
      const time=row.querySelector('.task-completion-time');
      time.dateTime=task.completedAt;time.textContent='Completed '+taskDateTime(task.completedAt);
      row.querySelector('.task-lock-state').textContent=locked?'Locked':'Editable until '+taskCompletionTime(taskLockDeadline(task));
    }
    const allLocked=selectedSection==='finished' && visibleTasks().length>0 && visibleTasks().every(taskIsLocked);
    $('dateStateText').textContent=allLocked?'Tasks locked':'Editable';
    $('lockIcon').textContent=allLocked?'▣':'●';
    $('dateStateText').parentElement.classList.toggle('locked',allLocked);
  }
  function refreshFinishedTaskLocks() {
    clearTimeout(taskLockTimer);
    if (!restored) return;
    const expired=todolist.tasks.filter(task=>task.completedAt && !task.lockedAt && taskIsLocked(task));
    if (expired.length) {
      // Save edits accepted before the deadline before making their rows read only.
      flushSession();
      for (const task of expired) task.lockedAt=taskLockDeadline(task);
      persistNow();
    }
    updateTaskLockControls();
    const deadlines=todolist.tasks.filter(task=>task.completedAt && !task.lockedAt).map(task=>Date.parse(task.completedAt)+FINISHED_TASK_EDIT_MS);
    if (deadlines.length) taskLockTimer=setTimeout(refreshFinishedTaskLocks,Math.min(2147483647,Math.max(1,Math.min(...deadlines)-Date.now())));
  }
  function renderTasks() {
    const finished=selectedSection === 'finished',tasks=visibleTasks();
    $('taskPanel').setAttribute('aria-labelledby',finished?'finishedTab':'todolistTab');
    $('taskHint').textContent=finished?'Finished tasks can be edited or unchecked for 5 minutes, then they lock.':'Tasks stay here until you check them off.';
    $('addTask').hidden=finished;
    $('taskList').setAttribute('aria-label',finished?'Finished tasks':'Tasks to do');
    $('taskList').replaceChildren();
    $('taskEmpty').hidden=tasks.length>0;
    $('taskEmpty').textContent=finished?'No finished tasks yet. Check a task in Todolist to move it here.':'No tasks yet. Tap + Add task to start.';
    for (const task of tasks) {
      const row=textNode('div','','task-row'+(finished?' completed':''));
      row.dataset.taskId=task.id;row.setAttribute('role','listitem');
      const label=textNode('label','','task-check'),checkbox=document.createElement('input');
      checkbox.type='checkbox';checkbox.className='task-checkbox';checkbox.checked=!!task.completedAt;
      checkbox.setAttribute('aria-label',taskCheckboxLabel(task));label.append(checkbox);
      const wrap=textNode('div','','task-editor'),input=document.createElement('textarea'),highlight=textNode('pre','','task-highlight');
      input.className='task-text';input.value=task.text;input.dir='auto';input.rows=1;input.spellcheck=true;
      input.placeholder='Write a task…';input.setAttribute('aria-label','Task');
      highlight.hidden=true;highlight.setAttribute('aria-hidden','true');
      wrap.append(highlight,input);
      const content=textNode('div','','task-content');content.append(wrap);
      const details=textNode('div','','task-details');
      details.append(textNode(validTimestamp(task.createdAt)?'time':'span','','task-added-time'));
      if (task.completedAt) {
        details.append(textNode('time','','task-completion-time'),textNode('span','','task-lock-state'));
      }
      content.append(details);
      row.append(label,content);$('taskList').append(row);
      sizeTaskInput(input);
      input.addEventListener('input',() => {
        if (taskIsLocked(task)) {
          input.value=task.text;sizeTaskInput(input);refreshFinishedTaskLocks();return;
        }
        task.text=input.value;task.updatedAt=isoNow();tasksChanged=true;
        checkbox.setAttribute('aria-label',taskCheckboxLabel(task));
        clearAddedWordHighlight();sizeTaskInput(input);updateMeta();scheduleAutosave();
      });
      checkbox.addEventListener('change',() => {
        if (taskIsLocked(task)) { checkbox.checked=true;refreshFinishedTaskLocks();return; }
        clearAddedWordHighlight();clearTimeout(typingTimer);
        task.completedAt=checkbox.checked?isoNow():'';task.lockedAt='';task.updatedAt=isoNow();tasksChanged=true;
        flushSession();renderTasks();updateMeta();
        showToast(checkbox.checked?'Task moved to Finished.':'Task moved to Todolist.');
      });
    }
    refreshFinishedTaskLocks();
  }
  function addTask() {
    if (!restored || selectedSection !== 'todolist') return;
    clearTimeout(typingTimer);clearAddedWordHighlight();
    const at=isoNow(),id=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    todolist.tasks.push({id,text:'',createdAt:at,updatedAt:at,completedAt:'',lockedAt:''});tasksChanged=true;
    flushSession();renderTasks();updateMeta();
    $('taskList').lastElementChild.querySelector('.task-text').focus();
  }
  function renderDate() {
    clearAddedWordHighlight();
    const date = fromKey(selectedKey), entry = activeRecord(), locked = sectionIsLocked();
    const today = selectedKey === todayKey,taskSection=isTaskSection();
    const jalali = jalaliForKey(selectedKey);
    $('dateKicker').textContent = taskSection ? 'ALL DAYS' : relativeDayLabel(selectedKey).toUpperCase();
    $('dateTitle').textContent = taskSection ? (selectedSection === 'finished' ? 'Finished' : 'Todolist') : longDate(date);
    $('dateSubtitle').textContent = taskSection ? 'Your tasks stay saved across every day' : jalali.day + ' ' + jalali.monthName + ' ' + jalali.year + ' · ' + nowTime();
    document.querySelector('.date-card').setAttribute('aria-label',taskSection?'Persistent tasks':'Selected diary date');
    $('topDate').textContent = shortDate(new Date()) + ' · ' + nowTime();
    $('entryLabel').textContent = taskSection ? (selectedSection === 'finished' ? 'FINISHED TASKS' : 'TASKS TO DO') : selectedSection === 'notes'
      ? (today ? "TODAY'S NOTES" : selectedKey > todayKey ? 'FUTURE NOTES' : 'PAST NOTES')
      : (today ? "TODAY'S DIARY" : selectedKey > todayKey ? 'FUTURE DIARY' : 'PAST DIARY');
    $('diaryTab').classList.toggle('active', selectedSection === 'diary');
    $('notesTab').classList.toggle('active', selectedSection === 'notes');
    $('diaryTab').setAttribute('aria-selected', String(selectedSection === 'diary'));
    $('notesTab').setAttribute('aria-selected', String(selectedSection === 'notes'));
    for (const section of ['todolist','finished']) {
      $(section+'Tab').classList.toggle('active',selectedSection===section);
      $(section+'Tab').setAttribute('aria-selected',String(selectedSection===section));
    }
    $('diaryTab').setAttribute('aria-label', 'Diary' + (selectedKey !== todayKey ? ', read only' : ', editable'));
    $('notesTab').setAttribute('aria-label', 'Notes' + (selectedKey < todayKey ? ', read only' : ', editable'));
    $('dateStateText').textContent = locked ? (selectedSection === 'notes' ? 'Notes locked' : 'Diary locked') : 'Editable';
    $('lockIcon').textContent = locked ? '▣' : '●';
    $('date-state');
    $('dateStateText').parentElement.classList.toggle('locked', locked);
    $('editor').readOnly = locked;
    $('editor').value = entry.text || '';
    $('editor').setAttribute('aria-label', selectedSection === 'notes' ? 'Notes' : 'Diary entry');
    $('editor').placeholder = locked ? (selectedSection === 'notes' ? 'Past notes are read only.' : 'Diary entries are editable only today.') : selectedSection === 'notes' ? 'Write notes for this date…' : 'Write about your day…';
    $('previousDay').disabled = false;
    $('previousDay').hidden=taskSection;
    $('editorWrap').hidden=taskSection;
    $('taskPanel').hidden=!taskSection;
    if (taskSection) renderTasks();
    updateNavigation();
    const state = $('saveState'); state.className = locked ? 'save-state locked' : entry.savedAt ? 'save-state saved' : 'save-state';
    state.innerHTML = '<i class="status-dot"></i><span>' + (locked ? 'Locked' : entry.savedAt ? 'Saved' : 'Ready') + '</span>';
    updateSavedAt(entry); updateMeta(); updateLineNumbers();
    $('editor').scrollTop = 0;
  }
  function renderClock() {
    if (!restored) return;
    const now = new Date(), key = dateKey(now);
    $('topDate').textContent = shortDate(now) + ' · ' + nowTime(now);
    if (key !== todayKey) {
      // Re-evaluate the lock boundary whenever the app remains open over midnight.
      clearTimeout(typingTimer); commitCurrent();
      todayKey = key;
      selectedKey = todayKey;
      if (!isTaskSection()) selectedSection = 'diary';
      for (const date of Object.keys(entries)) if (isLocked(date)) entries[date].locked = true;
      getEntry(todayKey); renderDate(); schedulePersist();
    } else if (selectedKey === todayKey && !isTaskSection()) {
      const j = jalaliForKey(selectedKey);
      $('dateSubtitle').textContent = j.day + ' ' + j.monthName + ' ' + j.year + ' · ' + nowTime(now);
    }
    refreshFinishedTaskLocks();
  }
  function selectDate(key, section=isTaskSection()?'diary':selectedSection) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
    clearTimeout(typingTimer);
    commitCurrent();
    selectedKey = key; selectedSection=section; getEntry(key); renderDate(); closeMenu(); persistNow();
  }
  function selectSection(section) {
    if ((section !== 'diary' && section !== 'notes' && !isTaskSection(section)) || section === selectedSection) return;
    clearTimeout(typingTimer);
    commitCurrent();
    selectedSection=section;
    renderDate();
    persistNow();
  }

  function textNode(tag, text, cls) { const node = document.createElement(tag); node.textContent = text; if (cls) node.className = cls; return node; }
  function dialog(title, body, buttons = [{label:'OK', value:'ok', className:'primary'}]) {
    $('dialogTitle').textContent = title; $('dialogBody').replaceChildren(body); const actions = $('dialogActions'); actions.replaceChildren();
    for (const button of buttons) { const el = textNode('button', button.label); if (button.className) el.className = button.className; el.addEventListener('click', () => { const result=typeof button.value === 'function' ? button.value() : button.value; if(result===false&&button.keepOpen)return; finishDialog(result); }); actions.append(el); }
    $('dialogBackdrop').hidden = false;
    return new Promise(resolve => { dialogResolve = resolve; });
  }
  function finishDialog(value) { $('dialogBackdrop').hidden = true; autosaveLogKey = ''; const resolve = dialogResolve; dialogResolve = null; if (resolve) resolve(value); }
  function closeMenu() {
    $('menuPopover').hidden = true;
    for (const button of document.querySelectorAll('[data-open-menu]')) button.setAttribute('aria-expanded', 'false');
  }

  function autosaveLogBody(key) {
    const body = textNode('div', '', 'autosave-log');
    const taskSection=isTaskSection(autosaveLogSection);
    body.append(textNode('p',taskSection ? 'Todolist and Finished · all days' : autosaveLogSection === 'notes' ? 'Notes · ' + longDate(fromKey(key)) : 'Diary · ' + longDate(fromKey(key)),'autosave-log-section'));
    const date = textNode('p', '', 'autosave-log-date');
    date.append(textNode('strong', new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(fromKey(key))), textNode('span', jalaliLabel(key)));
    if (!taskSection) body.append(date);
    const log = activeRecord(key,autosaveLogSection).saveLog;
    if (!log.length) {
      body.append(textNode('p', taskSection ? 'No autosave times have been recorded for your tasks yet.' : 'No autosave times have been recorded for this day yet.', 'hint'));
      return body;
    }
    const hasLegacy = log.some(item => item.source === 'legacy');
    const autoCount = log.reduce((sum,item) => sum + (item.source === 'autosave' ? item.count || 1 : 0), 0);
    const blockCount = log.filter(item => item.source === 'autosave').length;
    const summary = [autoCount + (autoCount === 1 ? ' autosave' : ' autosaves'), blockCount + (blockCount === 1 ? ' five-minute block' : ' five-minute blocks'), 'newest first'].join(' · ');
    body.append(textNode('p', summary + (hasLegacy ? ' · plus last known save' : ''), 'hint'));
    const list = textNode('ol', '', 'autosave-log-list');
    for (let index=log.length-1;index>=0;index--) {
      const item=log[index];
      const row = textNode('li', '', 'autosave-log-row');
      const at = new Date(item.at);
      const formattedTime=item.source === 'legacy' ? nowTime(at) : saveBlockLabel(item.at);
      const timeButton=textNode('button','','autosave-minute-link');
      const time = textNode('time', formattedTime);
      time.dateTime = item.at;
      timeButton.setAttribute('aria-label','Show words added during '+formattedTime);
      timeButton.title=item.source === 'legacy' ? 'Show words added at this save' : 'Show words added during this five-minute block';
      timeButton.append(time);
      timeButton.addEventListener('click',()=>showMinuteAdditions(key,index,autosaveLogSection));
      const details = textNode('span', '', 'autosave-log-details');
      const description = item.source === 'legacy' ? 'Last known save' : (item.count || 1) + ((item.count || 1) === 1 ? ' autosave in this block' : ' autosaves in this block');
      details.append(textNode('strong', item.line ? 'Line ' + item.line : 'Line not recorded', 'autosave-log-line'), textNode('small', description, 'hint'));
      row.append(timeButton, details);
      if (taskSection || dateKey(at) !== key) row.append(textNode('small', new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(at), 'hint'));
      list.append(row);
    }
    body.append(list);
    body.append(textNode('p', 'Autosaves are grouped into five-minute blocks (00–04, 05–09, and so on). Text still saves after typing pauses. The line shows where the last edit ended; each autosave saves the whole entry.', 'hint autosave-log-note'));
    if (hasLegacy) body.append(textNode('p', 'Earlier app versions kept only the last saved time. Older autosave times are unavailable.', 'hint autosave-legacy-note'));
    return body;
  }
  function refreshAutosaveLog() {
    if (autosaveLogKey && !$('dialogBackdrop').hidden) $('dialogBody').replaceChildren(autosaveLogBody(autosaveLogKey));
  }
  function clearAddedWordHighlight() {
    clearTimeout(addedWordsTimer); addedWordsTimer=0;
    $('editorHighlight').hidden=true; $('editorHighlight').replaceChildren();
    $('editor').classList.remove('showing-added-words');
    for (const highlight of document.querySelectorAll('.task-highlight')) { highlight.hidden=true;highlight.replaceChildren(); }
    for (const input of document.querySelectorAll('.task-text')) input.classList.remove('showing-added-words');
  }
  function locateMinuteAdditions(text,minute) {
    const tokens=wordTokens(text),used=new Set(),ranges=[];
    for(const group of minute.additions){
      const anchors=group.anchors?.length?group.anchors:group.words.map(word=>({word,line:group.line,before:[],after:[]}));
      for(const anchor of anchors){
        let best=null,bestScore=-1;
        for(let index=0;index<tokens.length;index++){
          const token=tokens[index],id=token.start+':'+token.end;
          if(token.word!==anchor.word||used.has(id))continue;
          let score=0;
          for(let i=1;i<=anchor.before.length;i++)if(token.before[token.before.length-i]===anchor.before[anchor.before.length-i])score+=2;
          for(let i=0;i<anchor.after.length;i++)if(token.after[i]===anchor.after[i])score+=2;
          if(token.line===anchor.line)score++;
          if(score>bestScore){best=token;bestScore=score;}
        }
        if(best){used.add(best.start+':'+best.end);ranges.push({start:best.start,end:best.end,line:best.line});}
      }
    }
    return ranges.sort((a,b)=>a.start-b.start);
  }
  function showMinuteAdditions(key,index,section=autosaveLogSection) {
    if(key===selectedKey&&section===selectedSection)flushSession();
    const entry=activeRecord(key,section),minute=entry.saveLog[index];
    finishDialog(null);
    if(!minute)return;
    clearAddedWordHighlight();
    if(key!==selectedKey||section!==selectedSection){if(!$('calendarPage').hidden)closeCalendar();selectedKey=key;selectedSection=section;renderDate();persistNow();}
    if(!minute.changesKnown&&!minute.additions.length){showToast('Word history is unavailable for this older save.');return;}
    if (isTaskSection(section)) { showTaskAdditions(minute);return; }
    const text=$('editor').value,ranges=locateMinuteAdditions(text,minute);
    if(!ranges.length){showToast('No words from this autosave block are in the current entry.');return;}
    const overlay=$('editorHighlight'),fragment=document.createDocumentFragment();
    let cursor=0;
    for(const range of ranges){
      if(range.start<cursor||range.end>text.length)continue;
      fragment.append(document.createTextNode(text.slice(cursor,range.start)));
      const mark=textNode('mark',text.slice(range.start,range.end),'editor-added-word highlighted');
      mark.dataset.line=String(range.line);
      fragment.append(mark);cursor=range.end;
    }
    fragment.append(document.createTextNode(text.slice(cursor)));
    overlay.replaceChildren(fragment);
    overlay.style.direction=getComputedStyle($('editor')).direction;
    overlay.hidden=false; $('editor').classList.add('showing-added-words');
    overlay.scrollTop=$('editor').scrollTop;overlay.scrollLeft=$('editor').scrollLeft;
    addedWordsTimer=setTimeout(clearAddedWordHighlight,5000);
  }
  function showTaskAdditions(block) {
    const ranges=locateMinuteAdditions(taskText(),block);
    let offset=0,marked=false;
    const rows=new Map(Array.from($('taskList').children,row=>[row.dataset.taskId,row]));
    for (const task of todolist.tasks) {
      const row=rows.get(task.id),end=offset+task.text.length;
      const matches=ranges.filter(range=>range.start>=offset && range.end<=end);
      if (row && matches.length) {
        const highlight=row.querySelector('.task-highlight'),fragment=document.createDocumentFragment();
        let cursor=0;
        for (const range of matches) {
          const start=range.start-offset,stop=range.end-offset;
          fragment.append(document.createTextNode(task.text.slice(cursor,start)),textNode('mark',task.text.slice(start,stop),'editor-added-word highlighted'));
          cursor=stop;
        }
        fragment.append(document.createTextNode(task.text.slice(cursor)));
        highlight.replaceChildren(fragment);highlight.style.direction=getComputedStyle(row.querySelector('.task-text')).direction;
        highlight.hidden=false;row.querySelector('.task-text').classList.add('showing-added-words');marked=true;
      }
      offset=end+1;
    }
    if (marked) addedWordsTimer=setTimeout(clearAddedWordHighlight,5000);
    else showToast('No words from this autosave block are in this task tab.');
  }
  function showAutosaveLog(key=selectedKey) {
    closeMenu();
    clearAddedWordHighlight();
    autosaveLogKey = key;
    autosaveLogSection = selectedSection;
    dialog(isTaskSection() ? 'Task autosave times' : autosaveLogSection === 'notes' ? 'Notes autosave times' : 'Autosave times', autosaveLogBody(key), [{label:'Close',value:null}]);
  }

  function closeCalendar() {
    closeMenu();
    $('calendarPage').hidden = true;
    $('app').hidden = false;
    updateNavigation();
    $('bottomCalendar').focus({preventScroll:true});
  }
  function showCalendar() {
    closeMenu();
    document.activeElement?.blur();
    calendarCursor = fromKey(selectedKey); calendarCursor.setDate(1);
    let focusedKey = selectedKey;
    const body = textNode('div', '', 'calendar-view');
    const head = document.createElement('div'); head.className = 'calendar-head';
    const back = textNode('button','‹'); const forward = textNode('button','›'); const title = textNode('strong','');
    back.setAttribute('aria-label', 'Previous month'); forward.setAttribute('aria-label', 'Next month');
    const monthTitle = textNode('div', '', 'calendar-month-title');
    const solarTitle = textNode('small', '', 'calendar-solar-month');
    monthTitle.setAttribute('aria-live', 'polite'); monthTitle.append(title, solarTitle);
    head.append(back,monthTitle,forward); body.append(head);
    const grid = document.createElement('div'); grid.className = 'calendar-grid'; body.append(grid);
    body.append(textNode('p', 'Gregorian day above · Solar Hijri day below', 'hint calendar-legend'));
    const preview = textNode('div', '', 'calendar-preview'); preview.setAttribute('aria-live', 'polite'); body.append(preview);
    const draw = () => {
      const month = calendarCursor.getMonth(), year = calendarCursor.getFullYear();
      title.textContent = new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric'}).format(calendarCursor);
      const firstSolar = jalaliForKey(dateKey(calendarCursor));
      const lastSolar = jalaliForKey(dateKey(new Date(year, month + 1, 0, 12)));
      solarTitle.textContent = firstSolar.year === lastSolar.year
        ? (firstSolar.month === lastSolar.month ? firstSolar.monthName : firstSolar.monthName + ' – ' + lastSolar.monthName) + ' ' + firstSolar.year
        : firstSolar.monthName + ' ' + firstSolar.year + ' – ' + lastSolar.monthName + ' ' + lastSolar.year;
      grid.replaceChildren(); for (const weekday of WEEKDAYS) grid.append(textNode('div',weekday,'weekday'));
      const offset = (calendarCursor.getDay() + 6) % 7, days = new Date(year, month + 1, 0).getDate();
      for (let i = 0; i < offset; i++) grid.append(textNode('div','','calendar-cell blank'));
      for (let day = 1; day <= days; day++) {
        const date = new Date(year,month,day,12), key = dateKey(date), cell = textNode('button','','calendar-cell');
        const jalali = jalaliForKey(key); cell.title = String(day) + ' ' + new Intl.DateTimeFormat(undefined,{month:'long'}).format(date) + ' · ' + jalaliLabel(key);
        cell.setAttribute('aria-label', cell.title);
        cell.dataset.date = key;
        cell.append(textNode('span',String(day),'calendar-gregorian'), textNode('span',String(jalali.day),'calendar-jalali'));
        if (key === focusedKey) cell.classList.add('selected'); if (key === todayKey) cell.classList.add('today'); if (isLocked(key)) cell.classList.add('locked');
        if (key > todayKey) cell.classList.add('future');
        if (entries[key] && (entries[key].text || entries[key].notes?.text)) cell.append(textNode('i','','entry-dot'));
        cell.addEventListener('click', () => {
          selectDate(key,'notes'); closeCalendar();
        }); grid.append(cell);
      }
      const future = focusedKey > todayKey;
      preview.replaceChildren(
        textNode('strong', new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(fromKey(focusedKey))),
        textNode('span', jalaliLabel(focusedKey)),
        textNode('small', future ? relativeDayLabel(focusedKey) + ' · Notes are editable, Diary is read only' : focusedKey === todayKey ? 'Today · choose Diary or Notes' : relativeDayLabel(focusedKey) + ' · Diary and Notes are read only')
      );
    };
    const changeMonth = amount => { calendarCursor.setMonth(calendarCursor.getMonth() + amount); focusedKey = dateKey(calendarCursor); draw(); };
    back.addEventListener('click', () => changeMonth(-1));
    forward.addEventListener('click', () => changeMonth(1));
    draw();
    $('calendarContent').replaceChildren(body);
    $('app').hidden = true;
    $('calendarPage').hidden = false;
    updateNavigation();
    $('calendarContent').scrollTop = 0;
    $('calendarBack').focus({preventScroll:true});
  }
  function showEntries() {
    closeMenu(); const body = document.createElement('div'); body.className = 'entry-list';
    const keys = Object.keys(entries).filter(key => entries[key].text || entries[key].notes?.text || key === todayKey).sort().reverse();
    if (!keys.length) body.append(textNode('p','Your dated diary entries and notes will appear here after you write and pause.','hint'));
    for (const key of keys) {
      const entry = entries[key], row = document.createElement('button'); row.className = 'entry-row';
      const main = textNode('span','','entry-row-main'); main.append(textNode('strong',longDate(fromKey(key))));
      const savedAt=entry.savedAt || entry.notes?.savedAt;
      main.append(textNode('small',jalaliLabel(key) + (savedAt ? ' · saved ' + nowTime(new Date(savedAt)) : '') + (entry.notes?.text ? ' · Notes' : '')));
      const defaultSection=entry.text?'diary':entry.notes?.text?'notes':'diary';
      row.append(main,textNode('span',isLocked(key) ? '▣' : '›','row-lock')); row.addEventListener('click', () => { selectDate(key,defaultSection); if (!$('calendarPage').hidden) closeCalendar(); finishDialog(true); }); body.append(row);
    }
    dialog('Entries',body,[{label:'Close',value:null}]);
  }
  function showClockFormat() {
    closeMenu(); const body = document.createElement('div');
    const choices = [];
    for (const [value, label] of [['24', '24-hour'], ['12', '12-hour']]) {
      const row = textNode('label', '', 'clock-format-row');
      const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'clock-format'; radio.value = value;
      radio.checked = value === (settings.use24Hour ? '24' : '12');
      row.append(radio, document.createTextNode(label)); body.append(row); choices.push(radio);
    }
    dialog('Clock format',body,[{label:'Cancel',value:false},{label:'Save',value:true,className:'primary'}]).then(ok => {
      if (!ok) return;
      settings.use24Hour = choices.find(input => input.checked).value === '24';
      renderClock();
      if (!isTaskSection()) $('dateSubtitle').textContent = jalaliLabel(selectedKey) + ' · ' + nowTime();
      updateSavedAt(activeRecord()); updateMenuPreferences(); schedulePersist();
      updateTaskLockControls();
    });
  }
  function showAbout() {
    closeMenu(); const body = document.createElement('div'); body.append(textNode('p','Diary keeps your writing on this device and works without an account or network connection.'),textNode('p','Dates use your device clock and show both the Gregorian calendar and the Iranian Solar Hijri month.'),textNode('p','When you stop typing, Diary records the current time and saves the entry automatically.')); dialog('About Diary',body);
  }
  const BACKUP_ITERATIONS = 310000;
  const BACKUP_CHUNK_BYTES = 72 * 1024;
  function bytesToBase64(bytes) {
    let binary='';
    for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
    return btoa(binary);
  }
  function base64ToBytes(value) {
    const binary=atob(value),bytes=new Uint8Array(binary.length);
    for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);
    return bytes;
  }
  async function backupKey(password,salt,iterations) {
    const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function encryptedBackup(password) {
    flushSession();
    const snapshot=stateSnapshot();
    const plaintext=new TextEncoder().encode(JSON.stringify({format:'ADiaryT.Backup',version:1,exportedAt:isoNow(),entries:snapshot.entries,todolist:snapshot.todolist}));
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const key=await backupKey(password,salt,BACKUP_ITERATIONS);
    const aad=new TextEncoder().encode('ADiaryT.EncryptedBackup/v1');
    const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,plaintext));
    const archive={format:'ADiaryT.EncryptedBackup',version:1,kdf:'PBKDF2-SHA-256',iterations:BACKUP_ITERATIONS,cipher:'AES-256-GCM',salt:bytesToBase64(salt),iv:bytesToBase64(iv),ciphertext:bytesToBase64(ciphertext)};
    return JSON.stringify(archive);
  }
  function sendEncryptedBackup(archive) {
    const requestId='export'+(++requestCounter);pending.set(requestId,'Export');
    native('saveStart',{name:'ADiaryT-'+todayKey+'.adiary'},requestId);
    const bytes=new TextEncoder().encode(archive);
    for(let offset=0;offset<bytes.length;offset+=BACKUP_CHUNK_BYTES)
      native('saveChunk',{data:bytesToBase64(bytes.subarray(offset,Math.min(offset+BACKUP_CHUNK_BYTES,bytes.length)))},requestId);
    native('saveComplete',{},requestId);
  }
  function showExportBackup() {
    closeMenu();
    const body=document.createElement('div');
    body.append(textNode('p','This encrypted backup includes all dates, Diary entries, Notes, and autosave history, plus Todolist and Finished tasks. Keep the password safe; it cannot be recovered.','hint'));
    for(const [id,label] of [['backupPassword','Password'],['backupPasswordAgain','Confirm password']]){
      const row=textNode('label',label,'backup-password-row');
      const input=document.createElement('input');input.id=id;input.type='password';input.autocomplete='new-password';input.required=true;
      input.setAttribute('aria-label',label);row.append(input);body.append(row);
    }
    const error=textNode('p','','backup-password-error');error.hidden=true;body.append(error);
    dialog('Export encrypted diary',body,[{label:'Cancel',value:null},{label:'Create backup',className:'primary',keepOpen:true,value:()=>{
      const password=$('backupPassword').value,confirmation=$('backupPasswordAgain').value;
      if(password.length<8){error.textContent='Use a password with at least 8 characters.';error.hidden=false;return false;}
      if(password!==confirmation){error.textContent='The passwords do not match.';error.hidden=false;return false;}
      return password;
    }}]).then(async password=>{
      if(typeof password!=='string')return;
      $('backupPassword').value='';$('backupPasswordAgain').value='';
      try{sendEncryptedBackup(await encryptedBackup(password));}
      catch(_){showToast('Could not encrypt the diary backup.',5000);}
    });
  }
  function requestImportBackup() {
    closeMenu();
    const requestId='import'+(++requestCounter);pending.set(requestId,'Import');
    native('open',{},requestId);
  }
  function validateBackup(plainText) {
    const backup=JSON.parse(plainText);
    if(!backup||backup.format!=='ADiaryT.Backup'||backup.version!==1||!backup.entries||typeof backup.entries!=='object'||Array.isArray(backup.entries))
      throw new Error('This is not a supported ADiaryT backup.');
    const rawEntries=Object.entries(backup.entries);
    if(!rawEntries.length)throw new Error('This backup has no diary dates.');
    if(rawEntries.some(([key,value])=>!/^\d{4}-\d{2}-\d{2}$/.test(key)||!value||typeof value!=='object'||dateKey(fromKey(key))!==key))
      throw new Error('The backup contains an invalid diary date.');
    const imported=migrateDocuments({entries:backup.entries});
    if(Object.keys(imported).length!==rawEntries.length)throw new Error('The backup contains invalid diary data.');
    return {entries:imported,todolist:backup.todolist===undefined?null:normalizeTodolist(backup.todolist,true)};
  }
  function confirmImportedEntries(backup) {
    const imported=backup.entries;
    const dates=Object.keys(imported),existingCount=dates.filter(key=>{const old=entries[key];return old&&(old.text||old.savedAt||old.saveLog?.length||old.notes?.text||old.notes?.savedAt||old.notes?.saveLog?.length);}).length;
    const body=document.createElement('div');
    body.append(textNode('p','This encrypted backup contains '+dates.length+' '+(dates.length===1?'date':'dates')+'.'));
    body.append(textNode('p',existingCount+' matching '+(existingCount===1?'date will be replaced':'dates will be replaced')+'; other dates already on this device will be kept.','hint'));
    if (backup.todolist) body.append(textNode('p','Todolist and Finished tasks will also be restored. Matching tasks will be replaced; tasks added only on this device will be kept. Locked finished tasks on this device will be kept.','hint'));
    dialog('Restore encrypted diary',body,[{label:'Cancel',value:false},{label:'Restore backup',value:true,className:'primary'}]).then(ok=>{
      if(!ok)return;
      flushSession();
      const merged = {...stateSnapshot(), entries:{...entries, ...imported}};
      if (backup.todolist) {
        const ids=new Set(backup.todolist.tasks.map(task=>task.id));
        const locked=new Map(todolist.tasks.filter(taskIsLocked).map(task=>[task.id,task]));
        const tasks=[...backup.todolist.tasks.map(task=>locked.get(task.id)||task),...todolist.tasks.filter(task=>!ids.has(task.id))];
        merged.todolist={...backup.todolist,tasks,text:taskText(tasks)};
      }
      if (window.ADiaryTNative && !native('persist', merged)) {
        showToast('Could not save the restored diary to device storage.', 5000);
        return;
      }
      saveLocal(merged);
      entries = merged.entries;
      todolist=merged.todolist;
      renderDate();
      showToast('Imported '+dates.length+' '+(dates.length===1?'date':'dates')+'.');
    });
  }
  function promptBackupPassword(encodedArchive) {
    const body=document.createElement('div'),label=textNode('label','Backup password','backup-password-row');
    const input=document.createElement('input');input.id='importBackupPassword';input.type='password';input.autocomplete='current-password';input.setAttribute('aria-label','Backup password');label.append(input);body.append(label);
    const error=textNode('p','','backup-password-error');error.hidden=true;body.append(error);
    dialog('Import encrypted diary',body,[{label:'Cancel',value:null},{label:'Decrypt',className:'primary',keepOpen:true,value:()=>{
      if(!input.value){error.textContent='Enter the password for this backup.';error.hidden=false;return false;}
      return input.value;
    }}]).then(async password=>{
      if(typeof password!=='string')return;
      input.value='';
      try{
        const archive=JSON.parse(encodedArchive);
        if(!archive||archive.format!=='ADiaryT.EncryptedBackup'||archive.version!==1||archive.kdf!=='PBKDF2-SHA-256'||archive.cipher!=='AES-256-GCM'||!Number.isSafeInteger(archive.iterations)||archive.iterations<100000||archive.iterations>1000000)
          throw new Error('Unsupported encrypted backup format.');
        const key=await backupKey(password,base64ToBytes(archive.salt),archive.iterations);
        const aad=new TextEncoder().encode('ADiaryT.EncryptedBackup/v1');
        const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(archive.iv),additionalData:aad,tagLength:128},key,base64ToBytes(archive.ciphertext));
        confirmImportedEntries(validateBackup(new TextDecoder().decode(plaintext)));
      }catch(error){showToast(error.message==='Unsupported encrypted backup format.'?error.message:'Could not decrypt this backup. Check the password and selected file.',5000);}
    });
  }
  function handleAction(action) {
    switch (action) {
      case 'previous': selectDate(addDays(selectedKey,-1)); if (!$('calendarPage').hidden) closeCalendar(); break;
      case 'next': selectDate(addDays(selectedKey,1)); if (!$('calendarPage').hidden) closeCalendar(); break;
      case 'today': selectDate(todayKey,'diary'); if (!$('calendarPage').hidden) closeCalendar(); break;
      case 'calendar': if ($('calendarPage').hidden) showCalendar(); else closeMenu(); break;
      case 'entries': showEntries(); break;
      case 'darkMode': closeMenu(); settings.dark = !settings.dark; applyTheme(); schedulePersist(); break;
      case 'clockFormat': showClockFormat(); break;
      case 'about': showAbout(); break;
      case 'export': showExportBackup(); break;
      case 'import': requestImportBackup(); break;
    }
  }
  function nativeEvent(event) {
    const p = event.payload || {}, requestId = event.requestId;
    if(event.type==='importStart'){
      if (pending.get(requestId) !== 'Import') return;
      if(!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>64*1024*1024){pending.delete(requestId);showToast('The selected encrypted backup is too large or invalid.',5000);return;}
      importTransfer={requestId,bytes:p.bytes,chunks:[],length:0};
      return;
    }
    if(event.type==='importChunk'){
      if(!importTransfer||importTransfer.requestId!==requestId)return;
      if(typeof p.data!=='string'||importTransfer.length+p.data.length>90*1024*1024){importTransfer=null;pending.delete(requestId);showToast('The selected encrypted backup is too large.',5000);return;}
      importTransfer.chunks.push(p.data);importTransfer.length+=p.data.length;
      return;
    }
    if(event.type==='importComplete'){
      if(!importTransfer||importTransfer.requestId!==requestId)return;
      const transfer=importTransfer;importTransfer=null;pending.delete(requestId);
      try{
        const archiveBytes=base64ToBytes(transfer.chunks.join(''));
        if(archiveBytes.length!==transfer.bytes)throw new Error('size');
        promptBackupPassword(new TextDecoder().decode(archiveBytes));
      }catch(_){showToast('The selected file is not a valid encrypted diary backup.',5000);}
      return;
    }
    if (pending.has(requestId)) {
      const operation = pending.get(requestId);
      pending.delete(requestId);
      if (event.type === 'saved') showToast('Encrypted diary backup exported');
      else if (event.type === 'error') showToast(p.message || operation + ' failed', 5000);
      else if (event.type === 'cancelled') showToast(operation + ' cancelled');
    }
    if (event.type === 'bootstrap') bootstrap(p);
  }
  function bindEvents() {
    for (const button of document.querySelectorAll('[data-open-menu]')) button.addEventListener('click', e => {
      e.stopPropagation();
      if (!$('menuPopover').hidden) { closeMenu(); return; }
      updateMenuPreferences(); $('menuPopover').hidden = false; button.setAttribute('aria-expanded', 'true');
    });
    $('menuPopover').addEventListener('click', e => { const button = e.target.closest('[data-action]'); if (button) handleAction(button.dataset.action); });
    for (const button of document.querySelectorAll('.bottom-nav [data-action]')) button.addEventListener('click', () => handleAction(button.dataset.action));
    $('previousDay').addEventListener('click', () => handleAction('previous'));
    $('diaryTab').addEventListener('click', () => selectSection('diary'));
    $('notesTab').addEventListener('click', () => selectSection('notes'));
    $('todolistTab').addEventListener('click', () => selectSection('todolist'));
    $('finishedTab').addEventListener('click', () => selectSection('finished'));
    $('addTask').addEventListener('click',addTask);
    window.addEventListener('resize',() => { if (isTaskSection()) for (const input of document.querySelectorAll('.task-text')) sizeTaskInput(input); });
    document.fonts.ready.then(() => { if (isTaskSection()) for (const input of document.querySelectorAll('.task-text')) sizeTaskInput(input); });
    $('calendarBack').addEventListener('click', closeCalendar);
    $('savedAt').addEventListener('click', () => showAutosaveLog());
    $('savedAt').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showAutosaveLog(); } });
    $('editor').addEventListener('input', () => { clearAddedWordHighlight(); updateMeta(); updateLineNumbers(); scheduleAutosave(); });
    $('editor').addEventListener('scroll', () => { $('lineNumbers').scrollTop = $('editor').scrollTop; $('editorHighlight').scrollTop=$('editor').scrollTop; $('editorHighlight').scrollLeft=$('editor').scrollLeft; });
    $('dialogClose').addEventListener('click', () => finishDialog(null));
    $('dialogBackdrop').addEventListener('click', e => { if (e.target === $('dialogBackdrop')) finishDialog(null); });
    document.addEventListener('click', e => { if (!e.target.closest('#menuPopover') && !e.target.closest('[data-open-menu]')) closeMenu(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && handleBack()) e.preventDefault(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushSession(); else renderClock(); }); window.addEventListener('pagehide', flushSession);
    window.addEventListener('pageshow',renderClock);
  }
  function handleBack() {
    if (!$('dialogBackdrop').hidden) { finishDialog(null); return true; }
    if (!$('menuPopover').hidden) { closeMenu(); return true; }
    if (!$('calendarPage').hidden) { closeCalendar(); return true; }
    return false;
  }
  bindEvents();
  setInterval(renderClock, 30000); clockTimer = setInterval(renderClock, 30000);
  window.App = {nativeEvent, flushSession, handleBack};
  native('ready');
}());
