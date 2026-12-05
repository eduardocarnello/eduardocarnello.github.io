/* Interface do /manifest: gerador de petições + calculadora judicial. */
document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    const CONFIG = {
        juizo: 'AO JUÍZO DO JUIZADO ESPECIAL CÍVEL DA COMARCA DE MARÍLIA/SP',
        cidade: 'Marília',
        proxy: 'https://falling-morning-2baa.eduardocarnello.workers.dev',
        dataDir: '../calculadora/data/'
    };
    const E = window.CalcEngine;
    const $ = (id) => document.getElementById(id);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    const NBSP = ' ';
    const brl = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); // "R$ 1,00" com espaço não separável
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fd = E.fmtDate;
    const store = {
        get: (k, d) => { try { const v = localStorage.getItem('manifest.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set: (k, v) => { try { localStorage.setItem('manifest.' + k, JSON.stringify(v)); } catch (e) { /* sem storage */ } }
    };

    /** "1.234,56" | "1234,56" | "1234.56" | "R$ 10" → número (NaN se vazio/ inválido). */
    const parseMoney = (str) => {
        let s = String(str || '').replace(/[^\d,.-]/g, '');
        if (!s) return NaN;
        if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
        else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
        return parseFloat(s);
    };
    const money = (str) => { const v = parseMoney(str); return isNaN(v) ? 0 : v; };
    const fmtMoneyInput = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const longDate = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

    const val = (id) => $(id).value.trim();
    const chk = (id) => $(id).checked;
    const radio = (name) => (document.querySelector(`input[name="${name}"]:checked`) || {}).value || '';
    /** ['a', 'b', 'c'] → 'a, b e c' */
    const joinE = (arr) => (arr.length > 1 ? `${arr.slice(0, -1).join(', ')} e ${arr[arr.length - 1]}` : (arr[0] || ''));
    const noAccent = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    let toastTimer;
    const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); };

    // =====================================================================
    // Máscaras e comportamentos de campos (delegados: valem para linhas novas)
    // =====================================================================
    const maskCNJ = (v) => v.replace(/\D/g, '').slice(0, 20)
        .replace(/(\d{7})(\d)/, '$1-$2').replace(/(\d{7}-\d{2})(\d)/, '$1.$2')
        .replace(/(\d{7}-\d{2}\.\d{4})(\d)/, '$1.$2').replace(/(\d{7}-\d{2}\.\d{4}\.\d)(\d)/, '$1.$2')
        .replace(/(\d{7}-\d{2}\.\d{4}\.\d\.\d{2})(\d)/, '$1.$2');
    /** Máscara de data. Aceita só dígitos (05112026) ou com barras e dia/mês de 1 dígito (5/11/2026 → 05/11/2026). */
    const maskDate = (v) => {
        // dia/mês de 1 dígito seguidos de barra ganham zero à esquerda; o resto é tratado como sequência de dígitos
        const parts = v.replace(/[^\d/]/g, '').split('/');
        const digits = parts.map((s, i) => (i < 2 && i < parts.length - 1 && s.length === 1 ? '0' + s : s)).join('');
        const out = digits.slice(0, 8).replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2})\/(\d{2})(\d)/, '$1/$2/$3');
        return /\/$/.test(v) && (out.length === 2 || out.length === 5) ? out + '/' : out;
    };
    const maskCpfCnpj = (v) => {
        v = v.replace(/\D/g, '').slice(0, 14);
        if (v.length <= 11) return v.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
        return v.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
    };
    const maskPhone = (v) => {
        v = v.replace(/\D/g, '').slice(0, 11);
        if (v.length > 10) return v.replace(/^(\d\d)(\d{5})(\d{4}).*/, '($1) $2-$3');
        if (v.length > 6) return v.replace(/^(\d\d)(\d{4})(\d{0,4}).*/, '($1) $2-$3');
        if (v.length > 2) return v.replace(/^(\d\d)(\d{0,5}).*/, '($1) $2');
        return v;
    };
    const maskCep = (v) => v.replace(/\D/g, '').slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
    /** Completa "5" → 05/MM/AAAA atual, "5/3" → 05/03/AAAA, ano com 2 dígitos → 20xx/19xx. */
    const completeDate = (value) => {
        if (!value) return value;
        const parts = value.split('/');
        if (parts.length === 3 && parts[2].length === 4) return value;
        const now = new Date();
        let [day, month, year] = [parts[0] || '', parts[1] || '', parts[2] || ''];
        if (!day) return value;
        if (!month) month = String(now.getMonth() + 1);
        if (!year) year = String(now.getFullYear());
        if (year.length < 4) year = parseInt(year, 10) < 50 ? '20' + year.padStart(2, '0') : '19' + year.padStart(2, '0');
        return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
    };

    document.addEventListener('input', (e) => {
        const t = e.target;
        if (!(t instanceof HTMLInputElement)) return;
        const cls = t.classList;
        if (cls.contains('date-input')) t.value = maskDate(t.value);
        else if (cls.contains('cnj-input')) t.value = maskCNJ(t.value);
        else if (cls.contains('cpf-input')) t.value = maskCpfCnpj(t.value);
        else if (cls.contains('phone-input')) t.value = maskPhone(t.value);
    });
    document.addEventListener('focusout', (e) => {
        const t = e.target;
        if (!(t instanceof HTMLInputElement)) return;
        if (t.classList.contains('date-input') && t.value) {
            const v = completeDate(t.value);
            if (v !== t.value) { t.value = v; t.dispatchEvent(new Event('input', { bubbles: true })); }
            t.classList.toggle('border-red-400', !!t.value && !E.parseDate(t.value));
        }
        if (t.classList.contains('money-input') && t.value) {
            const v = parseMoney(t.value);
            const nv = isNaN(v) ? '' : fmtMoneyInput(v);
            if (nv !== t.value) { t.value = nv; t.dispatchEvent(new Event('input', { bubbles: true })); }
        }
    });

    // =====================================================================
    // Índices (IPCA-15 → Tabela TJSP; Taxa Legal SGS 29543) — API do BCB via proxy, com cache local
    // =====================================================================
    let indicesReady = false;
    const setIndicesStatus = (state, extra = '') => {
        const dot = $('indices-status-dot'), txt = $('indices-status-text');
        dot.className = 'inline-block h-2 w-2 rounded-full ' + ({ online: 'bg-green-500', cache: 'bg-yellow-400', offline: 'bg-red-500' }[state] || 'bg-yellow-400 animate-pulse');
        txt.textContent = ({ online: 'Índices atualizados (BCB)', cache: 'Índices do cache local', offline: 'Índices indisponíveis' }[state] || 'Sincronizando índices...') + extra;
    };
    const fetchJson = async (url, opts) => {
        const r = await fetch(url, opts);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (!Array.isArray(j) || !j.length) throw new Error('Série vazia');
        return j;
    };
    const loadIndices = async () => {
        setIndicesStatus('loading');
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const ate = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
        const de = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear() - 6}`;
        let source = 'online';
        const withFallback = async (serie, from, file) => {
            for (let attempt = 0; attempt < 2; attempt++) {
                try { return await fetchJson(`${CONFIG.proxy}/?serie=${serie}&de=${from}&ate=${ate}`); } catch (e) { /* tenta de novo / cache */ }
            }
            source = 'cache';
            return fetchJson(CONFIG.dataDir + file, { cache: 'no-store' });
        };
        try {
            const [ipca15, taxaLegal] = await Promise.all([
                withFallback(7478, de, 'ipca15.json'),
                withFallback(29543, '01/08/2024', 'taxalegal.json').catch(() => null)
            ]);
            E.setData({ tabela: TJSPIndices.buildTabela(ipca15, TJSPIndices.baseTabela), taxaLegalMap: taxaLegal ? TJSPIndices.computeTaxaLegalMap(taxaLegal) : {} });
            indicesReady = true;
            setIndicesStatus(taxaLegal ? source : 'offline', taxaLegal ? '' : ' (sem Taxa Legal: juros pós-08/2024 bloqueados)');
        } catch (err) {
            console.error(err);
            setIndicesStatus('offline');
        }
        recalc();
    };

    // =====================================================================
    // Abas e montagem do painel de cálculo (um único painel, movido conforme o contexto)
    // =====================================================================
    const calcPanel = $('calc-panel');
    let currentTab = 'manifest';
    let lockedCalcType = null;

    const mountCalcPanel = (container, lockType) => {
        if (calcPanel.parentElement !== container) container.appendChild(calcPanel);
        lockedCalcType = lockType || null;
        if (lockType && $('calc-type').value !== lockType) $('calc-type').value = lockType;
        $('calc-type-wrap').classList.toggle('hidden', !!lockType);
        updateCalcTypeView();
    };

    let calcTabType = null; // tipo escolhido na aba Calculadora (o gerador pode trocar o tipo do painel)
    const setTab = (tab, { fromHash = false } = {}) => {
        if (currentTab === 'calc' && tab !== 'calc') calcTabType = $('calc-type').value;
        currentTab = tab;
        $('tab-manifest').classList.toggle('active', tab === 'manifest');
        $('tab-calc').classList.toggle('active', tab === 'calc');
        $('manifest-app').classList.toggle('hidden', tab !== 'manifest');
        $('calc-app').classList.toggle('hidden', tab !== 'calc');
        $('actions-manifest').classList.toggle('hidden', tab !== 'manifest');
        $('actions-manifest').classList.toggle('flex', tab === 'manifest');
        $('actions-calc').classList.toggle('hidden', tab !== 'calc');
        $('actions-calc').classList.toggle('flex', tab === 'calc');
        if (tab === 'calc') {
            mountCalcPanel($('calc-mount-calc'), null);
            if (calcTabType && $('calc-type').value !== calcTabType) { $('calc-type').value = calcTabType; updateCalcTypeView(); }
        } else syncManifestCalcMount();
        if (!fromHash) history.replaceState(null, '', tab === 'calc' ? '#calculadora' : location.pathname + location.search);
        recalc();
    };
    $('tab-manifest').addEventListener('click', () => setTab('manifest'));
    $('tab-calc').addEventListener('click', () => setTab('calc'));

    // Nº do processo: um campo em cada aba, sempre sincronizados
    const procInputs = [$('process-number'), $('process-number-calc')];
    procInputs.forEach(inp => inp.addEventListener('input', () => { const v = maskCNJ(inp.value); procInputs.forEach(o => { o.value = v; }); }));
    const processNumber = () => $('process-number').value.trim();

    // =====================================================================
    // CALCULADORA — condenação
    // =====================================================================
    const ROW_TYPES = [
        ['Dano Material', 'credit'], ['Dano Moral', 'credit'], ['Restituição', 'credit'], ['Multa', 'credit'],
        ['Última Atualização', 'credit'], ['Dedução/Pagamento Parcial', 'deduction'], ['Multa (%)', 'percentFine'], ['Outro', 'credit']
    ];
    const addCalcRow = (preset = {}) => {
        const row = document.createElement('div');
        row.className = 'calc-row grid grid-cols-2 md:grid-cols-12 gap-2 items-end p-3 border border-gray-200 rounded-xl bg-white';
        row.innerHTML = `
            <div class="col-span-2 md:col-span-3">
                <label class="lbl">Descrição</label>
                <select class="row-type inp">${ROW_TYPES.map(([t]) => `<option>${t}</option>`).join('')}</select>
                <input class="row-other inp mt-1 hidden" placeholder="Qual?">
            </div>
            <div class="md:col-span-2"><label class="lbl row-value-label">Valor (R$)</label><input class="row-value inp money-input" inputmode="decimal" placeholder="1.000,00"></div>
            <div class="md:col-span-3"><label class="lbl row-cdate-label">Correção desde</label><input class="row-cdate inp date-input" placeholder="DD/MM/AAAA"></div>
            <div class="md:col-span-3"><label class="lbl">Juros desde</label><input class="row-idate inp date-input" placeholder="DD/MM/AAAA"></div>
            <div class="col-span-2 md:col-span-1 flex md:justify-center"><button type="button" class="row-remove btn btn-ghost btn-xs text-red-600 w-full md:w-auto" title="Remover linha">✕</button></div>`;
        $('calc-rows').appendChild(row);
        if (preset.type) row.querySelector('.row-type').value = preset.type;
        if (preset.value) row.querySelector('.row-value').value = preset.value;
        syncRowType(row);
        return row;
    };
    const syncRowType = (row) => {
        const type = row.querySelector('.row-type').value;
        const kind = (ROW_TYPES.find(([t]) => t === type) || [])[1];
        row.querySelector('.row-other').classList.toggle('hidden', type !== 'Outro');
        const idate = row.querySelector('.row-idate');
        const cdate = row.querySelector('.row-cdate');
        idate.disabled = kind !== 'credit';
        cdate.disabled = kind === 'percentFine';
        if (idate.disabled) idate.value = '';
        if (cdate.disabled) cdate.value = '';
        idate.placeholder = kind === 'credit' ? 'DD/MM/AAAA' : 'não se aplica';
        cdate.placeholder = kind === 'percentFine' ? 'não se aplica' : 'DD/MM/AAAA';
        row.querySelector('.row-value-label').textContent = kind === 'percentFine' ? 'Percentual (%)' : 'Valor (R$)';
        row.querySelector('.row-value').classList.toggle('money-input', kind !== 'percentFine');
        row.querySelector('.row-cdate-label').textContent = kind === 'deduction' ? 'Data do pagamento' : 'Correção desde';
    };
    $('calc-rows').addEventListener('change', (e) => { if (e.target.classList.contains('row-type')) syncRowType(e.target.closest('.calc-row')); });
    $('calc-rows').addEventListener('click', (e) => {
        if (!e.target.closest('.row-remove')) return;
        if ($$('.calc-row').length > 1) e.target.closest('.calc-row').remove();
        else $$('input', e.target.closest('.calc-row')).forEach(i => { i.value = ''; });
        scheduleRecalc();
    });
    $('add-row-btn').addEventListener('click', () => { addCalcRow().querySelector('.row-value').focus(); });

    const readCondemnation = (finalDate) => ({
        finalDate,
        fine523: $('fine-523').checked,
        rows: $$('.calc-row').map(row => {
            const type = row.querySelector('.row-type').value;
            const kind = (ROW_TYPES.find(([t]) => t === type) || [])[1];
            const description = type === 'Outro' ? (row.querySelector('.row-other').value.trim() || 'Outro') : (type === 'Multa (%)' ? 'Multa' : type);
            return {
                kind, description, value: kind === 'percentFine' ? money(row.querySelector('.row-value').value) : money(row.querySelector('.row-value').value),
                correctionDate: E.parseDate(row.querySelector('.row-cdate').value), interestDate: E.parseDate(row.querySelector('.row-idate').value)
            };
        })
    });

    // =====================================================================
    // CALCULADORA — acordo
    // =====================================================================
    const penaltySelect = $('ag-penalty');
    penaltySelect.innerHTML = '<option value="0">Sem multa</option>' + [5, 10, 15, 20, 25, 30, 40, 50, 100].map(p => `<option value="${p}">${p}%</option>`).join('') + '<option value="custom">Outro %</option>';
    penaltySelect.value = String(store.get('penalty', 20));
    if (!penaltySelect.value) penaltySelect.value = '20';
    penaltySelect.addEventListener('change', () => {
        $('ag-penalty-custom').classList.toggle('hidden', penaltySelect.value !== 'custom');
        if (penaltySelect.value !== 'custom') store.set('penalty', penaltySelect.value);
        else $('ag-penalty-custom').focus();
    });
    const penaltyPercent = () => penaltySelect.value === 'custom' ? (parseMoney($('ag-penalty-custom').value) || 0) : (parseFloat(penaltySelect.value) || 0);

    const installmentMode = () => (document.querySelector('input[name="installment-mode"]:checked') || {}).value || 'regular';

    const addGroupRow = () => {
        const tr = document.createElement('tr');
        tr.className = 'group-row border-t border-gray-100';
        tr.innerHTML = `
            <td class="p-1.5"><input type="number" min="1" class="group-qty inp inp-sm sched-field" placeholder="6"></td>
            <td class="p-1.5"><input class="group-value inp inp-sm money-input sched-field" inputmode="decimal" placeholder="400,00"></td>
            <td class="p-1.5"><input class="group-date inp inp-sm date-input sched-field" placeholder="DD/MM/AAAA"></td>
            <td class="p-1.5 text-center"><button type="button" class="group-remove text-red-500 hover:text-red-700 font-bold px-2" title="Remover grupo">✕</button></td>`;
        $('groups-list').appendChild(tr);
        return tr;
    };
    $('add-group-btn').addEventListener('click', () => addGroupRow().querySelector('.group-qty').focus());
    $('groups-list').addEventListener('click', (e) => {
        if (!e.target.closest('.group-remove')) return;
        e.target.closest('.group-row').remove();
        refreshSchedule();
    });

    let scheduleError = null;
    const scheduleSpec = () => {
        scheduleError = null;
        if (installmentMode() === 'irregular') {
            const groups = [];
            $$('.group-row').forEach((tr, i) => {
                const qtyRaw = tr.querySelector('.group-qty').value.trim();
                const valRaw = tr.querySelector('.group-value').value.trim();
                const dateRaw = tr.querySelector('.group-date').value.trim();
                const bad = (el, on) => el.classList.toggle('border-red-400', on);
                if (!qtyRaw && !valRaw && !dateRaw) return; // linha vazia: ignora
                const g = { qty: parseInt(qtyRaw, 10) || 0, value: money(valRaw), firstDue: E.parseDate(dateRaw) };
                bad(tr.querySelector('.group-qty'), !(g.qty > 0));
                bad(tr.querySelector('.group-value'), !(g.value > 0));
                bad(tr.querySelector('.group-date'), !g.firstDue && dateRaw.length >= 10);
                if (g.qty > 0 && g.value > 0 && g.firstDue) groups.push(g);
                else if (!scheduleError) scheduleError = `Grupo ${i + 1} das parcelas: informe quantidade, valor e 1º vencimento (DD/MM/AAAA).`;
            });
            return groups.length ? { mode: 'irregular', groups } : null;
        }
        const count = parseInt($('ag-count').value, 10) || 0;
        const value = money($('ag-value').value);
        const firstDue = E.parseDate($('ag-first-due').value);
        if (count <= 0 || count > 600 || !(value > 0) || !firstDue) return null;
        return { mode: 'regular', count, value, firstDue, lastValue: $('ag-last-different').checked ? money($('ag-last-value').value) : 0 };
    };

    // Estado das parcelas (paga, data/valor do depósito), preservado ao mudar o cronograma
    let schedule = [];
    let parcelState = [];
    const refreshSchedule = () => {
        const spec = scheduleSpec();
        schedule = spec ? E.buildSchedule(spec) : [];
        while (parcelState.length < schedule.length) parcelState.push({ paid: false, payDate: '', payValue: '' });
        renderParcelTable();
        scheduleRecalc();
    };
    const renderParcelTable = () => {
        $('parcel-section').classList.toggle('hidden', !schedule.length);
        const finalDate = E.parseDate($('calc-final-date').value) || E.today();
        $('parcel-tbody').innerHTML = schedule.map((p, i) => {
            const st = parcelState[i];
            const cls = st.paid ? 'paid' : (p.due <= finalDate ? 'overdue' : 'future');
            const tag = st.paid ? '' : (p.due <= finalDate ? '<span class="chip bg-red-100 text-red-700 ml-1">vencida</span>' : '<span class="chip bg-gray-100 text-gray-500 ml-1">a vencer</span>');
            return `<tr class="parcel-row ${cls} border-t border-gray-100" data-i="${i}">
                <td class="p-1.5 whitespace-nowrap font-medium">${p.n}/${schedule.length}</td>
                <td class="p-1.5 whitespace-nowrap">${fd(p.due)}${tag}</td>
                <td class="p-1.5 text-right whitespace-nowrap">${esc(brl(p.value))}</td>
                <td class="p-1.5 text-center"><input type="checkbox" class="parcel-paid chk" ${st.paid ? 'checked' : ''} aria-label="Parcela ${p.n} paga"></td>
                <td class="p-1.5"><input class="parcel-date inp inp-sm date-input w-28" placeholder="${fd(p.due)}" value="${esc(st.payDate)}" ${st.paid ? '' : 'disabled'}></td>
                <td class="p-1.5"><input class="parcel-value inp inp-sm money-input w-28" inputmode="decimal" placeholder="${esc(fmtMoneyInput(p.value))}" value="${esc(st.payValue)}" ${st.paid ? '' : 'disabled'}></td>
            </tr>`;
        }).join('');
        updateParcelSummary();
    };
    const updateParcelSummary = () => {
        const paidN = schedule.filter((_, i) => parcelState[i].paid).length;
        const total = E.round2(schedule.reduce((a, p) => a + p.value, 0));
        const adjusted = schedule.filter((p, i) => parcelState[i].paid && (parcelState[i].payDate || parcelState[i].payValue)).length;
        $('parcel-summary').textContent = schedule.length
            ? `${schedule.length} parcelas · total do acordo ${brl(total)} · ${paidN} paga(s)${adjusted ? ` · ${adjusted} com depósito ajustado` : ''}. Deixe data/valor do depósito em branco quando forem iguais ao vencimento/parcela.`
            : '';
        if (document.activeElement !== $('ag-paid-count')) {
            const seq = parcelState.slice(0, schedule.length).findIndex(s => !s.paid);
            const contiguous = seq === -1 ? schedule.length : seq;
            $('ag-paid-count').value = paidN === contiguous ? String(paidN) : '';
            $('ag-paid-count').placeholder = paidN === contiguous ? '' : `${paidN}*`;
        }
    };
    $('parcel-tbody').addEventListener('change', (e) => {
        const tr = e.target.closest('.parcel-row'); if (!tr) return;
        const i = +tr.dataset.i;
        if (e.target.classList.contains('parcel-paid')) {
            const checked = e.target.checked;
            parcelState[i].paid = checked;
            renderParcelTable();
            const el = $('parcel-tbody').querySelector(`tr[data-i="${i}"] ${checked ? '.parcel-date' : '.parcel-paid'}`);
            if (el) el.focus(); // mantém o foco na mesma linha (navegação por teclado)
        }
        scheduleRecalc();
    });
    $('parcel-tbody').addEventListener('input', (e) => {
        const tr = e.target.closest('.parcel-row'); if (!tr) return;
        const i = +tr.dataset.i;
        if (e.target.classList.contains('parcel-date')) { e.target.value = maskDate(e.target.value); parcelState[i].payDate = e.target.value; }
        if (e.target.classList.contains('parcel-value')) parcelState[i].payValue = e.target.value;
        updateParcelSummary();
        scheduleRecalc();
    });
    $('ag-paid-count').addEventListener('input', () => {
        const n = Math.max(0, Math.min(schedule.length, parseInt($('ag-paid-count').value, 10) || 0));
        parcelState.forEach((s, i) => { s.paid = i < n; });
        renderParcelTable();
        scheduleRecalc();
    });

    const addExtraRow = () => {
        const row = document.createElement('div');
        row.className = 'extra-row grid grid-cols-2 md:grid-cols-12 gap-2 items-end';
        row.innerHTML = `
            <div class="col-span-2 md:col-span-6"><label class="lbl">Descrição</label><input class="extra-desc inp inp-sm" placeholder="Ex.: Valor bloqueado via SISBAJUD e levantado"></div>
            <div class="md:col-span-3"><label class="lbl">Data</label><input class="extra-date inp inp-sm date-input" placeholder="DD/MM/AAAA"></div>
            <div class="md:col-span-2"><label class="lbl">Valor (R$)</label><input class="extra-value inp inp-sm money-input" inputmode="decimal"></div>
            <div class="md:col-span-1"><button type="button" class="extra-remove btn btn-ghost btn-xs text-red-600 w-full">✕</button></div>`;
        $('extras-list').appendChild(row);
        return row;
    };
    $('add-extra-btn').addEventListener('click', () => addExtraRow().querySelector('.extra-desc').focus());
    $('extras-list').addEventListener('click', (e) => { if (e.target.closest('.extra-remove')) { e.target.closest('.extra-row').remove(); scheduleRecalc(); } });

    const readAgreement = (finalDate) => {
        if (scheduleError) { const err = new Error(scheduleError); err.code = 'INPUT'; throw err; }
        return readAgreementData(finalDate);
    };
    const readAgreementData = (finalDate) => ({
        finalDate,
        parcels: schedule.map((p, i) => ({
            ...p, paid: parcelState[i].paid,
            payDate: E.parseDate(parcelState[i].payDate) || null,
            payValue: money(parcelState[i].payValue) || null
        })),
        method: (document.querySelector('input[name="ag-method"]:checked') || {}).value,
        defaultDate: E.parseDate($('ag-default-date').value),
        withInterest: $('ag-interest').checked,
        penaltyPercent: penaltyPercent(),
        penaltyBase: (document.querySelector('input[name="penalty-base"]:checked') || {}).value,
        extras: $$('.extra-row').map(r => ({ description: r.querySelector('.extra-desc').value.trim(), date: E.parseDate(r.querySelector('.extra-date').value), value: money(r.querySelector('.extra-value').value) }))
    });

    // =====================================================================
    // Cálculo ao vivo
    // =====================================================================
    let lastCalc = null;
    let calcMessage = null; // { level: 'hint' | 'error', text }
    let recalcTimer;
    const scheduleRecalc = () => { clearTimeout(recalcTimer); recalcTimer = setTimeout(recalc, 220); };

    const updateCalcTypeView = () => {
        const isAgreement = $('calc-type').value === 'agreement';
        $('condemnation-block').classList.toggle('hidden', isAgreement);
        $('agreement-block').classList.toggle('hidden', !isAgreement);
    };
    $('calc-type').addEventListener('change', () => { updateCalcTypeView(); recalc(); });

    $('calc-panel').addEventListener('input', (e) => {
        if (e.target.classList.contains('sched-field')) { refreshSchedule(); return; }
        if (e.target.closest('#parcel-tbody') || e.target.id === 'ag-paid-count') return;
        if (e.target.id === 'calc-final-date') renderParcelTable();
        scheduleRecalc();
    });
    $('calc-panel').addEventListener('change', (e) => {
        if (e.target.closest('#parcel-tbody')) return;
        if (e.target.name === 'installment-mode') {
            $('regular-fields').classList.toggle('hidden', installmentMode() !== 'regular');
            $('irregular-fields').classList.toggle('hidden', installmentMode() !== 'irregular');
            if (installmentMode() === 'irregular' && !$$('.group-row').length) addGroupRow();
            refreshSchedule();
            return;
        }
        if (e.target.id === 'ag-last-different') $('ag-last-value').classList.toggle('hidden', !e.target.checked);
        if (e.target.classList.contains('sched-field')) { refreshSchedule(); return; }
        if (e.target.name === 'ag-method') store.set('method', e.target.value);
        scheduleRecalc();
    });

    const recalc = () => {
        clearTimeout(recalcTimer);
        if (!indicesReady) {
            lastCalc = null;
            calcMessage = { level: 'hint', text: 'Carregando os índices de correção e juros...' };
        } else {
            try {
                const finalDate = E.parseDate($('calc-final-date').value) || E.today();
                lastCalc = $('calc-type').value === 'agreement' ? E.calcAgreement(readAgreement(finalDate)) : E.calcCondemnation(readCondemnation(finalDate));
                calcMessage = null;
            } catch (err) {
                if (!err.code) console.error(err);
                lastCalc = null;
                calcMessage = { level: err.code === 'EMPTY' ? 'hint' : 'error', text: err.code ? err.message : 'Erro inesperado no cálculo: ' + err.message };
            }
        }
        renderCalcResults();
        updateActionTotals();
        onCalcChanged();
    };

    const renderCalcResults = () => {
        const box = $('calc-results');
        if (!lastCalc) {
            const color = calcMessage && calcMessage.level === 'error' ? 'text-red-700 bg-red-50' : 'text-gray-500 bg-slate-50';
            box.innerHTML = `<div class="p-4 rounded-xl text-sm ${color}">${esc(calcMessage ? calcMessage.text : '')}</div>`;
            return;
        }
        const c = lastCalc;
        const rows = c.rows.map(r => {
            const neg = r.kind === 'deduction';
            return `<tr class="border-t border-gray-100">
                <td><div class="font-medium ${neg ? 'text-green-700' : 'text-gray-800'}">${neg ? '(-) ' : ''}${esc(r.description)}</div>
                    <div class="text-xs text-gray-400">${esc(r.detail || '')}${r.detail ? ' · ' : ''}índices ${DocPDF.fx6(r.indexInitial)} → ${DocPDF.fx6(r.indexFinal)}</div></td>
                <td class="text-right whitespace-nowrap">${esc(brl(r.originalValue))}</td>
                <td class="text-right whitespace-nowrap">${esc(brl(r.totalCorrection))}</td>
                <td class="text-right whitespace-nowrap">${neg && !r.totalInterest ? '-' : esc(brl(r.totalInterest))}</td>
                <td class="text-right whitespace-nowrap font-semibold ${neg ? 'text-green-700' : ''}">${esc(brl(r.total))}</td></tr>`;
        }).join('');
        const summary = c.summaryLines.map(s => `<div class="flex justify-between gap-4 ${s.strong ? 'font-bold text-gray-900' : 'text-gray-700'}">
                <span>${esc(s.label)}</span><span class="whitespace-nowrap ${s.tone === 'deduction' ? 'text-green-700' : s.tone === 'fine' ? 'text-red-600' : ''}">${esc(brl(s.value))}</span></div>`).join('');
        const warn = (c.warnings || []).map(w => `<p class="text-xs text-amber-700">⚠ ${esc(w)}</p>`).join('');
        box.innerHTML = `
            <div class="overflow-x-auto"><table class="result-table w-full text-sm">
                <thead class="bg-slate-50 text-gray-600 text-xs uppercase"><tr><th class="text-left">Descrição</th><th class="text-right">Original</th><th class="text-right">Correção</th><th class="text-right">Juros</th><th class="text-right">Subtotal</th></tr></thead>
                <tbody>${rows}</tbody></table></div>
            <div class="p-4 border-t space-y-1 text-sm">${summary}
                <div class="flex justify-between items-center gap-4 pt-3 mt-2 border-t-2 border-indigo-500">
                    <span class="font-bold text-gray-900">Valor total do débito</span>
                    <span class="text-2xl font-bold text-indigo-700 whitespace-nowrap">${esc(brl(c.grandTotal))}</span></div>
                <div class="pt-2 space-y-1">${warn}${(c.notes || []).map(n => `<p class="text-xs text-gray-500 italic">${esc(n)}</p>`).join('')}</div>
            </div>`;
    };

    const updateActionTotals = () => {
        const txt = lastCalc ? `Total do cálculo: <b class="text-indigo-700">${esc(brl(lastCalc.grandTotal))}</b>` : '';
        $('actions-calc-total').innerHTML = txt;
        $('actions-total').innerHTML = isCalcType(manifestType()) ? txt : '';
        ['calc-preview-btn', 'calc-pdf-btn', 'calc-to-petition-btn'].forEach(id => { $(id).disabled = !lastCalc; });
    };

    // =====================================================================
    // GERADOR — partes
    // =====================================================================
    const addParty = (name = '', cpf = '') => {
        const row = document.createElement('div');
        row.className = 'party-row flex gap-2';
        row.innerHTML = `
            <input class="party-name inp flex-[2] uppercase auto-field" placeholder="Nome completo" value="${esc(name)}" autocomplete="off">
            <input class="party-cpf inp flex-1 cpf-input" placeholder="CPF/CNPJ (opcional)" inputmode="numeric" value="${esc(cpf)}" autocomplete="off">
            <button type="button" class="party-remove btn btn-ghost btn-xs text-red-600" title="Remover">✕</button>`;
        $('parties-list').appendChild(row);
        syncPartyRemoveButtons();
        return row;
    };
    const syncPartyRemoveButtons = () => { const rows = $$('.party-row'); rows.forEach(r => { r.querySelector('.party-remove').style.visibility = rows.length > 1 ? 'visible' : 'hidden'; }); };
    $('add-party-btn').addEventListener('click', () => { addParty().querySelector('.party-name').focus(); refreshAutoText(); });
    $('parties-list').addEventListener('click', (e) => {
        if (!e.target.closest('.party-remove')) return;
        e.target.closest('.party-row').remove(); syncPartyRemoveButtons(); refreshAutoText();
    });
    const getParties = () => $$('.party-row').map(r => ({ name: r.querySelector('.party-name').value.trim().toUpperCase(), cpf: r.querySelector('.party-cpf').value.trim() })).filter(p => p.name);

    // =====================================================================
    // GERADOR — tipos, seções e textos
    // =====================================================================
    /** title e intro podem depender dos campos; kw = palavras extras para a busca de pedidos. */
    const TYPES = {
        opcao1: { title: 'MANIFESTAÇÃO', intro: (v) => `${v.apresenta} sua MANIFESTAÇÃO, nos seguintes termos:`, hint: 'Escreva abaixo o que a parte pede, com as palavras dela.', kw: 'outros pedido livre texto' },
        opcao2: { title: 'EMENDA À INICIAL', intro: (v) => `${v.vem} apresentar EMENDA À INICIAL, nos seguintes termos:`, hint: 'Explique o motivo da emenda e se há documentos juntados; para incluir parte, use "Incluir parte".', kw: 'corrigir pedido incluir reu autor aditamento' },
        opcao3: {
            title: () => { const end = !!enderecoTxt(), ct = !!(val('contato-tel') || val('contato-email')); return end && ct ? 'ATUALIZAÇÃO DE ENDEREÇO E CONTATO' : (ct && !end ? 'ATUALIZAÇÃO DE CONTATO' : 'ATUALIZAÇÃO DE ENDEREÇO'); },
            intro: (v) => `${v.vem} informar a ATUALIZAÇÃO DOS SEUS DADOS, nos seguintes termos:`, hint: 'Digite o CEP: rua, bairro e cidade são preenchidos sozinhos. Pode informar só telefone/e-mail.', kw: 'mudou mudanca celular whatsapp email telefone'
        },
        opcao4: { title: 'INDICAÇÃO DE ENDEREÇO', intro: (v) => `${v.vem} INDICAR O ENDEREÇO DA PARTE CONTRÁRIA, nos seguintes termos:`, hint: 'Informe de quem é o endereço e digite o CEP. Telefone/e-mail da outra parte ajudam na citação.', kw: 'novo endereco reu citacao carta devolvida ar negativo' },
        pesquisaEndereco: { title: 'PEDIDO DE PESQUISA DE ENDEREÇO', intro: (v) => `${v.vem} requerer a PESQUISA DE ENDEREÇO da parte contrária, nos seguintes termos:`, hint: 'Use quando a parte não sabe onde a outra mora e a carta voltou. O CPF/CNPJ ajuda na pesquisa.', kw: 'localizar nao sabe endereco sisbajud infojud renajud siel reu nao encontrado' },
        juntada: { title: 'JUNTADA DE DOCUMENTOS', intro: (v) => `${v.vem} requerer a JUNTADA DE DOCUMENTOS, nos seguintes termos:`, hint: 'Relacione os documentos em "Documentos anexos" (abaixo do texto).', kw: 'anexar comprovante trazer documentos' },
        prazo: { title: 'PEDIDO DE PRAZO', intro: (v) => `${v.vem} requerer PRAZO, nos seguintes termos:`, hint: 'Escolha prazo ou sobrestamento, os dias e o motivo.', kw: 'suspensao suspender dilacao mais tempo' },
        nomeacaoDefensoria: { title: 'PEDIDO DE NOMEAÇÃO DE ADVOGADO', intro: (v) => `${v.vem} requerer a NOMEAÇÃO DE ADVOGADO PELA DEFENSORIA PÚBLICA, nos seguintes termos:`, hint: 'Para recorrer é obrigatório advogado: escolha "recorrer da sentença" e atenda antes do fim do prazo de 10 dias.', kw: 'recurso recorrer oab convenio dativo gratuito' },
        desistencia: {
            title: () => ({ parcial: 'DESISTÊNCIA PARCIAL', execucao: 'DESISTÊNCIA DA EXECUÇÃO', semBens: 'EXTINÇÃO DA EXECUÇÃO E CERTIDÃO DE CRÉDITO' }[radio('desist-tipo')] || 'DESISTÊNCIA DA AÇÃO'),
            intro: (v) => `${v.vem} requerer a ${{ parcial: 'DESISTÊNCIA PARCIAL DA AÇÃO', execucao: 'DESISTÊNCIA DA EXECUÇÃO', semBens: 'EXTINÇÃO DA EXECUÇÃO' }[radio('desist-tipo')] || 'DESISTÊNCIA DA AÇÃO'}, nos seguintes termos:`,
            hint: 'No Juizado a desistência não depende da concordância do réu. "Sem bens" serve para o credor que não achou o que penhorar.', kw: 'extincao arquivar nao quer mais corréu certidao de credito sem bens'
        },
        desarquivamento: { title: 'PEDIDO DE DESARQUIVAMENTO', intro: (v) => `${v.vem} requerer o DESARQUIVAMENTO DO PROCESSO, nos seguintes termos:`, hint: 'Se o motivo for acordo descumprido ou execução, faça em seguida o pedido específico (com cálculo).', kw: 'arquivado reabrir' },
        certidao: { title: 'PEDIDO DE CERTIDÃO', intro: (v) => `${v.vem} requerer a EXPEDIÇÃO DE CERTIDÃO, nos seguintes termos:`, hint: '', kw: 'objeto e pe protesto transito credito' },
        ausencia: { title: 'JUSTIFICATIVA DE AUSÊNCIA À AUDIÊNCIA', intro: (v) => `${v.vem} JUSTIFICAR SUA AUSÊNCIA À AUDIÊNCIA, nos seguintes termos:`, hint: 'Anexe o comprovante do motivo (atestado, declaração do empregador...) em "Documentos anexos".', kw: 'faltou falta nao compareceu atestado revelia custas extinto' },
        audiencia: {
            title: () => ({ virtual: 'PARTICIPAÇÃO EM AUDIÊNCIA POR VIDEOCONFERÊNCIA', presencial: 'PARTICIPAÇÃO PRESENCIAL EM AUDIÊNCIA', conciliacao: 'PEDIDO DE AUDIÊNCIA DE CONCILIAÇÃO' }[radio('aud-pedido')] || 'REDESIGNAÇÃO DE AUDIÊNCIA'),
            intro: (v) => `${v.apresenta} sua MANIFESTAÇÃO${radio('aud-pedido') === 'conciliacao' ? '' : ' sobre a audiência designada'}, nos seguintes termos:`, hint: 'Para pedidos ANTES da audiência. Se a parte já faltou, use "Justificativa de Ausência".', kw: 'remarcar adiar virtual online video link teams presencial conciliacao tentar acordo marcar designar'
        },
        acordo: { title: 'ACORDO', intro: () => 'As partes acima qualificadas vêm informar que celebraram ACORDO, nos seguintes termos:', hint: 'Para quando as duas partes estão no balcão (ou já combinaram) e querem homologar. As duas assinam o termo.', kw: 'composicao amigavel transacao homologar homologacao as duas partes combinaram entraram em acordo' },
        parcelamento916: { title: 'PEDIDO DE PARCELAMENTO (ART. 916 DO CPC)', intro: (v) => `${v.vem} requerer o PARCELAMENTO DO DÉBITO, nos seguintes termos:`, hint: 'Direito do devedor na execução de título extrajudicial (cheque, nota promissória, contrato), no prazo dos embargos: 30% de entrada + até 6 parcelas com correção e juros de 1% ao mês. Em cumprimento de sentença a lei não prevê (art. 916, § 7º): prefira "Proposta de Acordo".', kw: 'parcelar 30% trinta por cento seis parcelas execucao titulo extrajudicial cheque nota promissoria devedor' },
        proposta: { title: 'PROPOSTA DE ACORDO', intro: (v) => `${v.vem} apresentar PROPOSTA DE ACORDO, nos seguintes termos:`, hint: 'Proposta de um lado só, para a outra parte responder. Se as duas já combinaram, use "Acordo entre as Partes". O valor das parcelas é calculado sozinho.', kw: 'parcelar parcelamento pagar aos poucos negociar desconto' },
        respostaProposta: { title: 'MANIFESTAÇÃO SOBRE PROPOSTA DE ACORDO', intro: (v) => `${v.vem} manifestar-se sobre a PROPOSTA DE ACORDO apresentada nos autos, nos seguintes termos:`, hint: '', kw: 'aceita aceitar concorda recusa contraproposta' },
        quitacao: {
            title: () => { const q = val('quit-tipo'); return /Obrigacao|Cumpriu/.test(q) ? 'INFORMAÇÃO DE CUMPRIMENTO DA OBRIGAÇÃO' : (q === 'devedorParcela' ? 'COMPROVAÇÃO DE PAGAMENTO' : (q === 'devedorAtraso' ? 'PEDIDO DE PRAZO PARA PAGAMENTO DE PARCELA' : 'INFORMAÇÃO DE PAGAMENTO E QUITAÇÃO')); },
            intro: (v) => `${v.apresenta} sua MANIFESTAÇÃO, nos seguintes termos:`, hint: 'Devedor: anexe o comprovante em "Documentos anexos".', kw: 'pagou recebeu comprovante extincao quitou cumpriu parcela atrasou atraso nova data'
        },
        levantamento: { title: 'PEDIDO DE LEVANTAMENTO DE VALORES', intro: (v) => `${v.vem} requerer o LEVANTAMENTO DE VALORES, nos seguintes termos:`, hint: 'Confira os dados bancários com o cartão ou o aplicativo do banco da parte. A conta deve estar no nome dela.', kw: 'mle mandado levantar sacar receber deposito dinheiro conta alvara transferencia' },
        indicacaoBens: { title: 'INDICAÇÃO DE BENS À PENHORA', intro: (v) => `${v.vem} INDICAR BENS PASSÍVEIS DE PENHORA e requerer medidas para o prosseguimento da execução, nos seguintes termos:`, hint: 'Marque as medidas; para RENAJUD ou mandado pode indicar o bem específico.', kw: 'sisbajud renajud infojud serasajud protesto bloqueio teimosinha veiculo imovel' },
        desbloqueioPenhora: {
            title: () => (radio('desb-objeto') === 'veiculo' ? 'PEDIDO DE RETIRADA DE RESTRIÇÃO DE VEÍCULO' : 'PEDIDO DE DESBLOQUEIO DE VALORES'),
            intro: (v) => `${v.vem} requerer o LEVANTAMENTO/DESBLOQUEIO DA PENHORA, nos seguintes termos:`, hint: 'Lembre de anexar extrato da conta e holerite/comprovante do benefício que mostrem a origem do valor.', kw: 'salario aposentadoria poupanca impenhoravel conta bloqueada renajud liberar'
        },
        descumprimentoObrigacao: { title: 'DESCUMPRIMENTO DE OBRIGAÇÃO', intro: (v) => `${v.vem} noticiar o DESCUMPRIMENTO DE OBRIGAÇÃO pela parte contrária, nos seguintes termos:`, hint: 'Para obrigação de fazer/não fazer/entregar (não é para dívida em dinheiro). Anexe prova do descumprimento, se houver.', kw: 'liminar tutela multa diaria astreintes nao cumpriu fazer entregar' },
        impugnacao: { title: 'IMPUGNAÇÃO À EXECUÇÃO', intro: (v) => `${v.vem} apresentar IMPUGNAÇÃO À EXECUÇÃO (EMBARGOS), nos seguintes termos:`, hint: 'Defesa do devedor na execução. Se o problema é só valor impenhorável bloqueado, use "Desbloqueio de Valores".', kw: 'embargos devedor excesso ja paguei calculo errado nulidade' },
        contestacao: { title: 'CONTESTAÇÃO', intro: (v) => `${v.vem} apresentar CONTESTAÇÃO, nos seguintes termos:`, hint: 'Digite a defesa falada pela parte ré. Pedido contraposto (art. 31 da Lei 9.099/95) pode ser escrito no próprio texto.', kw: 'defesa reu resposta pedido contraposto' },
        opcao8: { title: 'MANIFESTAÇÃO SOBRE A CONTESTAÇÃO', intro: (v) => `${v.vem} apresentar MANIFESTAÇÃO SOBRE A CONTESTAÇÃO, nos seguintes termos:`, hint: 'Texto padrão completo: não precisa acrescentar nada.', kw: 'replica' },
        opcao9: { title: 'MANIFESTAÇÃO SOBRE A CONTESTAÇÃO', intro: (v) => `${v.vem} apresentar MANIFESTAÇÃO SOBRE A CONTESTAÇÃO, nos seguintes termos:`, hint: 'Texto padrão completo; descreva só as provas no campo próprio e, se for o caso, arrole testemunhas.', kw: 'replica testemunhas' },
        opcao5: { title: 'MANIFESTAÇÃO SOBRE A CONTESTAÇÃO', intro: (v) => `${v.vem} apresentar MANIFESTAÇÃO SOBRE A CONTESTAÇÃO, nos seguintes termos:`, hint: 'Digite a réplica falada pela parte. Se for genérica, use os outros tipos de "Contestação".', kw: 'replica' },
        opcao6: { title: 'INDICAÇÃO DE PROVAS', intro: (v) => `${v.vem} INDICAR AS PROVAS que pretende produzir, nos seguintes termos:`, hint: 'Descreva as provas e, se houver, arrole até 3 testemunhas.', kw: 'testemunhas rol depoimento' },
        descumprimento: { title: 'DESCUMPRIMENTO DE ACORDO', intro: (v) => `${v.apresenta} sua MANIFESTAÇÃO, nos seguintes termos:`, hint: 'Monte o acordo, marque as parcelas pagas (ajustando data/valor do depósito) e escolha as medidas. O texto e o valor se atualizam sozinhos.', kw: 'nao pagou parcelas atrasadas calculo multa' },
        cumprimento: { title: 'CUMPRIMENTO DE SENTENÇA', intro: (v) => `${v.apresenta} sua MANIFESTAÇÃO, nos seguintes termos:`, hint: 'Lance os valores da condenação (data da correção e dos juros conforme a sentença). Marque a multa do art. 523 só se já houve intimação sem pagamento.', kw: 'execucao cobrar sentenca ganhou nao pagou calculo atualizar' }
    };
    const typeTitle = (t) => { const tt = TYPES[t].title; return typeof tt === 'function' ? tt() : tt; };

    /** Motivos de desbloqueio: [rótulo, frase que completa "uma vez que ..."]. */
    const IMP = (inc) => `verba impenhorável, nos termos do art. 833, ${inc}, do Código de Processo Civil`;
    const DESBLOQ = {
        salario: ['Salário', `são provenientes de **salário**, ${IMP('IV')}`],
        inss: ['Aposentadoria / pensão / benefício do INSS', `são provenientes de **benefício previdenciário**, ${IMP('IV')}`],
        social: ['Benefício social (Bolsa Família, BPC etc.)', `são provenientes de **benefício assistencial**, ${IMP('IV')}`],
        alimentos: ['Pensão alimentícia recebida', `são provenientes de **pensão alimentícia**, ${IMP('IV')}`],
        rescisao: ['Rescisão trabalhista / seguro-desemprego / FGTS', `são provenientes de **verbas trabalhistas**, de natureza alimentar e impenhorável, nos termos do art. 833, IV, do Código de Processo Civil`],
        poupanca: ['Poupança (até 40 salários mínimos)', 'estavam depositados em **caderneta de poupança**, em montante inferior a 40 salários mínimos, quantia impenhorável, nos termos do art. 833, X, do Código de Processo Civil'],
        reserva: ['Única reserva, até 40 salários mínimos (conta corrente/aplicação)', 'constituem sua **única reserva financeira**, em montante inferior a 40 salários mínimos, sendo impenhoráveis, conforme o art. 833, X, do Código de Processo Civil e a jurisprudência do Superior Tribunal de Justiça'],
        terceiro: ['Conta conjunta ou de outra pessoa', 'a conta atingida é **conjunta ou pertence a terceiro**, e os valores bloqueados não pertencem à parte executada'],
        pago: ['A dívida já foi paga', 'o débito executado **já foi quitado**'],
        acordo: ['Há acordo sendo pago em dia', 'o **acordo celebrado entre as partes vem sendo regularmente cumprido**'],
        excesso: ['Bloqueou mais do que a dívida', 'o bloqueio **excedeu o valor da dívida**, devendo ser liberada a quantia excedente, nos termos do art. 854, § 3º, II, do Código de Processo Civil'],
        outro: ['Outro (escrever)', '']
    };
    const DESBLOQ_VEIC = {
        trabalho: ['É instrumento de trabalho', 'é utilizado como **instrumento de trabalho**, sendo impenhorável, nos termos do art. 833, V, do Código de Processo Civil'],
        pago: ['A dívida já foi paga', 'o débito executado **já foi quitado**'],
        vendido: ['Foi vendido antes da restrição', 'foi **alienado antes do lançamento da restrição**, não mais pertencendo à parte executada'],
        outro: ['Outro (escrever)', '']
    };
    $('desbloqueio-motivo').innerHTML = Object.entries(DESBLOQ).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('');
    $('desb-veiculo-motivo').innerHTML = Object.entries(DESBLOQ_VEIC).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('');

    const isExecType = (t) => t === 'descumprimento' || t === 'cumprimento';
    const isCalcType = (t) => isExecType(t) || t === 'parcelamento916';
    const manifestType = () => $('manifestation-type').value;

    /** Concordância com o nº de solicitantes: v.f('requer') → 'requerem' quando há mais de um. */
    const PLURAL = {
        informa: 'informam', Informa: 'Informam', requer: 'requerem', Requer: 'Requerem', indica: 'indicam', Indica: 'Indicam',
        declara: 'declaram', Declara: 'Declaram', possui: 'possuem', pugna: 'pugnam', impugna: 'impugnam',
        cientificada: 'cientificadas', segura: 'seguras', hipossuficiente: 'hipossuficientes', 'sua réplica': 'sua réplica',
        'sua conta': 'suas contas', 'seu endereço atual é': 'seu endereço atual é', 'seus interesses': 'seus interesses',
        'do próprio sustento e de sua família': 'do próprio sustento e de suas famílias',
        ciente: 'cientes', 'propõe': 'propõem', concorda: 'concordam', apresenta: 'apresentam', recebeu: 'receberam', efetuou: 'efetuaram',
        cumpriu: 'cumpriram', pretende: 'pretendem', 'dá': 'dão', Ressalva: 'Ressalvam', Alega: 'Alegam', alega: 'alegam', entende: 'entendem',
        'pôde': 'puderam', Reconhece: 'Reconhecem', comprova: 'comprovam', deve: 'devem', CONCORDA: 'CONCORDAM', 'NÃO CONCORDA': 'NÃO CONCORDAM', possuir: 'possuírem', dispor: 'disporem'
    };
    const verbs = () => {
        const plural = getParties().length > 1;
        const f = (w) => (plural && PLURAL[w]) || w;
        return plural
            ? { apresenta: 'As partes acima qualificadas apresentam', vem: 'As partes acima qualificadas vêm', plural, f }
            : { apresenta: 'A parte acima qualificada apresenta', vem: 'A parte acima qualificada vem', plural, f };
    };

    const REPLICA = (v, peca = 'sua réplica') => [
        `${v.f('Declara')} ter sido ${v.f('cientificada')} da possibilidade de constituição de advogado particular ou da nomeação de advogado pela Defensoria Pública, após triagem e caso atendidos os critérios daquela instituição, sentindo-se ${v.f('segura')} para apresentar ${peca} nos seguintes termos:`,
        `${v.f('Declara')} ter lido a(s) contestação(ões) juntada(s) aos autos, ${v.f('impugna')} os argumentos da(s) parte(s) requerida(s), reiterando tudo o que foi exposto na inicial, e ${v.f('requer')} que seja afastada qualquer preliminar suscitada, bem como a narrativa dos fatos feita pela(s) parte(s) adversa(s).`,
        `${v.f('Declara')} que os fatos ocorreram da forma narrada na inicial e que a(s) parte(s) requerida(s) não comprovou(aram) suas alegações. Por fim, ${v.f('pugna')} pela total procedência da ação, nos mesmos termos da inicial.`
    ];

    const toRoman = (n) => { const m = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let r = ''; m.forEach(([v, s]) => { while (n >= v) { r += s; n -= v; } }); return r; };
    const listLines = (items) => items.map((it, i) => `${toRoman(i + 1)}. ${it}${i === items.length - 1 ? '.' : ';'}`);

    const medidas = () => {
        const out = [];
        const indiv = (id) => { const box = $(id).closest('.medida-item'); const c = box.querySelector('.individualizar-check'); const v = box.querySelector('.individualizar-input').value.trim(); return c.checked && v ? v : ''; };
        if ($('bens-sisbajud').checked) {
            const teimosinha = (document.querySelector('input[name="sisbajud-type"]:checked') || {}).value === 'teimosinha';
            out.push(`a pesquisa e bloqueio de valores em contas bancárias via SISBAJUD${teimosinha ? ' (com reiteração de 30 dias)' : ''}`);
        }
        if ($('bens-renajud').checked) {
            const v = indiv('bens-renajud');
            out.push(v ? `a pesquisa, bloqueio e penhora, via RENAJUD, do veículo ${v}` : 'a pesquisa, bloqueio e penhora de veículos via RENAJUD');
        }
        if ($('bens-mandado').checked) {
            const v = indiv('bens-mandado');
            out.push(v ? `a expedição de mandado de penhora e avaliação do(s) seguinte(s) bem(ns): ${v}` : 'a expedição de mandado de penhora e avaliação de bens');
        }
        if (chk('bens-infojud')) out.push('a pesquisa de bens nas declarações de renda da parte executada, via INFOJUD');
        if (chk('bens-serasajud')) out.push('a inclusão do nome da parte executada em cadastro de inadimplentes, via SERASAJUD (art. 782, § 3º, do Código de Processo Civil)');
        if (chk('bens-protesto')) out.push('a expedição de certidão para fins de protesto da dívida (art. 517 do Código de Processo Civil)');
        if (chk('bens-imovel')) out.push(`a penhora do imóvel ${val('bens-imovel-text').replace(/[.;]\s*$/, '') || '[matrícula e cartório]'}`);
        if (chk('bens-rosto')) out.push(`a penhora no rosto dos autos do processo ${val('bens-rosto-text').replace(/[.;]\s*$/, '') || '[nº do processo e vara]'}`);
        if ($('bens-outros-check').checked && $('bens-outros-text').value.trim()) out.push($('bens-outros-text').value.trim().replace(/[.;]\s*$/, ''));
        return out;
    };

    // Concordância de "quem pede" e "contra quem"
    const solicitante = () => {
        const v = $('exec-solicitante').value;
        if (v !== 'auto') return v;
        return getParties().length > 1 ? 'as partes exequentes' : 'a parte exequente';
    };
    const isPlural = (s) => /^(os|as) /.test(s);
    const contra = () => $('exec-contraria').value;
    const pela = (s) => s.replace(/^a /, 'pela ').replace(/^o /, 'pelo ').replace(/^as /, 'pelas ').replace(/^os /, 'pelos ');
    const da = (s) => s.replace(/^a /, 'da ').replace(/^o /, 'do ').replace(/^as /, 'das ').replace(/^os /, 'dos ');
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

    const parcelasNaoPagasTxt = (c) => {
        const ds = c.agreement.overdueUnpaid;
        if (!ds.length) return 'das parcelas pactuadas';
        if (ds.length === 1) return `da parcela de ${fd(ds[0])}`;
        if (ds.length <= 3) return `das parcelas de ${ds.slice(0, -1).map(fd).join(', ')} e ${fd(ds[ds.length - 1])}`;
        return `das parcelas vencidas a partir de ${fd(ds[0])} (${ds.length} parcelas)`;
    };

    /** Texto automático do corpo para o tipo atual (a partir dos campos). */
    const buildBody = () => {
        const t = manifestType();
        const v = verbs();
        const lines = [TYPES[t].intro(v)];
        const add = (s) => lines.push(s);
        switch (t) {
            case 'opcao3': case 'opcao4': {
                const end = enderecoTxt();
                const tel = val('contato-tel'), email = val('contato-email');
                const contatos = joinE([tel ? `o telefone/WhatsApp ${tel}` : '', email ? `o e-mail ${email}` : ''].filter(Boolean));
                if (t === 'opcao3') {
                    if (end || !contatos) add(`${v.f('Informa')} que seu endereço atual é: ${end || '[preencha o endereço]'}.`);
                    if (contatos) add(`${v.f('Informa')}${end ? ', ainda,' : ''} ${contatos}, para contato.`);
                    if (contatos && chk('contato-whats')) add(`${v.f('Declara')} que ${v.f('concorda')} em receber as intimações e comunicações do processo por ${joinE([tel ? 'aplicativo de mensagens (WhatsApp)' : '', email ? 'e-mail' : ''].filter(Boolean))}, ${tel && email ? 'nos contatos acima informados' : 'no contato acima informado'}.`);
                    add(`${v.f('Declara')} estar ${v.f('ciente')} de que ${v.f('deve')} comunicar ao Juízo qualquer nova mudança de endereço, sob pena de serem consideradas válidas as intimações enviadas ao endereço constante dos autos (art. 19, § 2º, da Lei nº 9.099/95).`);
                } else {
                    const nome = $('name-address').value.trim().toUpperCase();
                    const de = nome ? ` de **${nome}**` : ' da parte contrária';
                    if (end || !contatos) add(`${v.f('Indica')}, para fins de citação/intimação${de}, o seguinte endereço: ${end || '[preencha o endereço]'}.`);
                    if (contatos) add(`${v.f('Informa')}${end ? ', ainda,' : ''} ${contatos}${end ? ' da parte contrária' : de}, para tentativa de citação/intimação por meio eletrônico.`);
                    if (chk('end-oficial')) add(`${v.f('Requer')} que a diligência seja cumprida por oficial de justiça.`);
                }
                break;
            }
            case 'pesquisaEndereco': {
                const nome = val('pesq-nome').toUpperCase(), cpf = val('pesq-cpf'), fim = val('pesq-fim');
                const sis = ['SISBAJUD', 'INFOJUD', 'RENAJUD', 'SIEL'].filter(x => chk('pesq-' + x.toLowerCase()));
                const quem = nome ? `de **${nome}**${cpf ? ` (CPF/CNPJ nº ${cpf})` : ''}` : 'da parte contrária';
                add(`${v.f('Informa')} que não ${v.f('possui')} outros meios de localizar o endereço atual ${quem}, uma vez que restou negativa a tentativa de ${fim} no endereço constante dos autos.`);
                add(`Diante disso, ${v.f('requer')} a pesquisa de endereços por meio dos sistemas conveniados à disposição do Juízo${sis.length ? ` (${joinE(sis)})` : ''}, com a posterior ${fim} nos endereços localizados.`);
                break;
            }
            case 'juntada': {
                const fim = val('juntada-fim') === 'outro' ? (val('juntada-outro').replace(/\.\s*$/, '') || '[finalidade]') : val('juntada-fim');
                add(`${v.f('Requer')} a juntada dos documentos relacionados ao final deste termo, ${fim}.`);
                break;
            }
            case 'desarquivamento': {
                const motivo = val('desarq-motivo') === 'outro' ? (val('desarq-outro').replace(/\.\s*$/, '') || '[motivo]') : val('desarq-motivo');
                add(`${v.f('Requer')} o desarquivamento dos autos, ${motivo}.`);
                break;
            }
            case 'certidao': {
                const tipo = val('cert-tipo'), fim = val('cert-fim').replace(/\.\s*$/, '');
                const para = fim ? `, para fins de ${fim.replace(/^para (fins de )?/i, '')}` : '';
                if (tipo === 'objeto') add(`${v.f('Requer')} a expedição de **certidão de objeto e pé** do presente processo${para}.`);
                else if (tipo === 'transito') add(`${v.f('Requer')} a expedição de **certidão de trânsito em julgado** da sentença proferida nestes autos${para}.`);
                else if (tipo === 'protesto') add(`${v.f('Requer')} a expedição de **certidão de teor da decisão**, para fins de protesto, nos termos do art. 517 do Código de Processo Civil, uma vez que decorrido o prazo para pagamento voluntário sem a quitação do débito.`);
                else if (tipo === 'credito') add(`${v.f('Requer')} a expedição de **certidão de crédito** em seu favor${para}.`);
                else add(`${v.f('Requer')} a expedição de certidão ${fim || '[descreva a certidão e a finalidade]'}.`);
                break;
            }
            case 'ausencia': {
                const motivo = val('aus-motivo') === 'outro' ? (val('aus-outro').replace(/\.\s*$/, '') || '[motivo]') : val('aus-motivo');
                const aud = ['audiência', val('aus-tipo'), 'designada para o dia', `**${val('aus-data') || '[data]'}**`].filter(Boolean).join(' ');
                add(`${v.f('Informa')} que não ${v.f('pôde')} comparecer à ${aud} ${motivo}.`);
                const pedido = radio('aus-pedido');
                if (pedido === 'extinto') add(`Diante da justificativa apresentada, ${v.f('requer')} a reconsideração da sentença de extinção, com o prosseguimento do feito e a designação de nova audiência, ou, subsidiariamente, a isenção do pagamento das custas processuais, nos termos do art. 51, § 2º, da Lei nº 9.099/95.`);
                else if (pedido === 'revelia') add(`Diante da justificativa apresentada, ${v.f('requer')} que não sejam aplicados os efeitos da revelia, com a designação de nova data para a audiência.`);
                else add(`Diante da justificativa apresentada, ${v.f('requer')} a designação de nova data para a audiência.`);
                break;
            }
            case 'audiencia': {
                const des = val('aud-data') ? `designada para o dia **${val('aud-data')}**` : 'designada nos autos';
                const motivo = val('aud-motivo').replace(/^em raz[aã]o d[eoa] /i, '').replace(/\.\s*$/, '') || '[motivo]';
                const pedido = radio('aud-pedido');
                if (pedido === 'conciliacao') add(`${v.f('Requer')} a designação de audiência de conciliação, pois ${v.f('possui')} interesse em resolver o litígio por meio de acordo.`);
                else if (pedido === 'virtual') {
                    add(`${v.f('Requer')} autorização para participar por videoconferência da audiência ${des}, em razão de ${motivo}.`);
                    const ct = joinE([val('aud-tel') ? `o telefone/WhatsApp ${val('aud-tel')}` : '', val('aud-email') ? `o e-mail ${val('aud-email')}` : ''].filter(Boolean));
                    if (ct) add(`${v.f('Informa')}, para o envio do link de acesso, ${ct}.`);
                } else if (pedido === 'presencial') {
                    add(`${v.f('Requer')} que sua participação na audiência ${des} ocorra de forma presencial, nas dependências do Fórum, por não ${v.f('dispor')} de equipamento ou de acesso à internet adequados para participar por videoconferência.`);
                } else add(`${v.f('Requer')} a redesignação da audiência ${des}, em razão de ${motivo}.`);
                break;
            }
            case 'proposta': {
                const d = acordoDados(), credor = radio('prop-quem') === 'credor';
                const oque = credor ? 'receber a quantia total de' : 'o pagamento da quantia total de';
                add(d ? `Com o objetivo de encerrar o litígio, ${v.f('propõe')} ${oque} **${brl(d.total)}**${credor ? ', para a quitação do débito' : ''}, da seguinte forma: ${d.desc}.`
                    : `Com o objetivo de encerrar o litígio, ${v.f('propõe')} ${oque} [preencha o valor e as condições da proposta].`);
                acordoClausulas(d).forEach(add);
                add(`${v.f('Requer')} a intimação da parte contrária para que se manifeste sobre a proposta e, havendo concordância, a homologação do acordo, para que produza os efeitos legais.`);
                if (chk('prop-suspender')) add(`${v.f('Requer')}, ainda, a suspensão dos atos de penhora até a manifestação da parte contrária.`);
                break;
            }
            case 'respostaProposta': {
                const r = radio('resp-tipo');
                if (r === 'recusa') add(`${v.f('Informa')} que **${v.f('NÃO CONCORDA')}** com a proposta de acordo apresentada pela parte contrária e ${v.f('requer')} o prosseguimento do feito.`);
                else if (r === 'contra') {
                    const d = acordoDados(), credor = radio('prop-quem') === 'credor';
                    add(`${v.f('Informa')} que não ${v.f('concorda')} com a proposta apresentada pela parte contrária, mas, com o objetivo de encerrar o litígio, ${v.f('apresenta')} a seguinte contraproposta:`);
                    add(d ? `${credor ? 'Recebimento' : 'Pagamento'} da quantia total de **${brl(d.total)}**${credor ? ', para a quitação do débito' : ''}, da seguinte forma: ${d.desc}.` : '[preencha o valor e as condições da contraproposta]');
                    acordoClausulas(d).forEach(add);
                    add(`${v.f('Requer')} a intimação da parte contrária para que se manifeste sobre a contraproposta.`);
                } else {
                    add(`${v.f('Informa')} que **${v.f('CONCORDA')}** com a proposta de acordo apresentada pela parte contrária e ${v.f('requer')} a sua homologação, para que produza os efeitos legais.`);
                    if (chk('resp-banco')) add(`${v.f('Informa')}, para o recebimento dos valores, os seguintes dados bancários: ${bankTxt()}.`);
                }
                break;
            }
            case 'acordo': {
                const d = acordoDados();
                const nomes = (arr, ph) => (arr.length ? joinE(arr.map(x => `**${x.name}**`)) : ph);
                const sol = nomes(getParties(), '[nome do solicitante]'), outra = nomes(acordoOutras(), '[nome da outra parte]');
                const [pagador, credor] = radio('ac-pagador') === 'solicitante' ? [sol, outra] : [outra, sol];
                const plural = (radio('ac-pagador') === 'solicitante' ? getParties() : acordoOutras()).length > 1;
                const cl = [d ? `${pagador} ${plural ? 'pagarão' : 'pagará'} a ${credor} a quantia total de **${brl(d.total)}**, da seguinte forma: ${d.desc}.`
                    : `${pagador} ${plural ? 'pagarão' : 'pagará'} a ${credor} [preencha o valor e as condições do acordo].`, ...acordoClausulas(d)];
                cl.forEach((c, i) => add(`${i + 1}. ${c}`));
                add(radio('ac-fim') === 'suspender'
                    ? 'As partes requerem a homologação do presente acordo, com a suspensão da execução até o seu integral cumprimento, nos termos do art. 922 do Código de Processo Civil.'
                    : 'As partes requerem a homologação do presente acordo por sentença, para que produza seus efeitos legais, com a extinção do processo, nos termos do art. 487, III, "b", do Código de Processo Civil.');
                break;
            }
            case 'parcelamento916': {
                const d = dados916();
                const venc = val('p916-venc') || '[data do vencimento]';
                add(`${v.f('Reconhece')} o crédito da parte exequente, no valor atualizado de **${d ? brl(d.total) : '[valor do cálculo]'}**, conforme cálculo anexo, e ${v.f('requer')} o parcelamento do débito, nos termos do art. 916 do Código de Processo Civil.`);
                const E1 = d ? brl(d.entrada) : '[valor da entrada]', S = d ? brl(d.saldo) : '[saldo]', P = d ? brl(d.parcela) : '[valor da parcela]', n = d ? d.n : parseInt(val('p916-n'), 10);
                const pct = d && d.acima ? 'superior a 30% do valor em execução' : 'correspondente a 30% do valor em execução';
                const saldo = n === 1 ? `que o saldo de ${S} seja pago em parcela única, com vencimento em ${venc}, acrescida de correção monetária e de juros de 1% ao mês`
                    : `que o saldo de ${S} seja pago em ${n} parcelas mensais de ${P}, vencendo a primeira em ${venc} e as demais no mesmo dia dos meses seguintes, acrescidas de correção monetária e de juros de 1% ao mês`;
                add(radio('p916-dep') === 'prazo'
                    ? `Para tanto, ${v.f('requer')} o prazo de 5 dias para comprovar o depósito de ${E1}, ${pct}, e ${saldo}.`
                    : `Para tanto, ${v.f('comprova')} o depósito de ${E1}, ${pct}, conforme comprovante anexo, e ${v.f('requer')} ${saldo}.`);
                add(`${v.f('Requer')}, ainda, a intimação da parte exequente para manifestação e, deferido o parcelamento, a suspensão dos atos executivos, nos termos do art. 916, § 3º, do Código de Processo Civil.`);
                break;
            }
            case 'quitacao': {
                const q = val('quit-tipo');
                const ext = `${v.f('requer')} a extinção do processo, nos termos do art. 924, II, do Código de Processo Civil`;
                const pago = `${money(val('quit-valor')) > 0 ? `, no importe de ${brl(money(val('quit-valor')))}` : ''}${val('quit-data') ? `, em ${val('quit-data')}` : ''}, ${val('quit-forma')}`;
                const parc = val('quit-parcela') ? `da parcela ${val('quit-parcela').replace(/\s*de\s*/i, '/').replace(/\.$/, '')} do acordo` : 'de parcela do acordo';
                if (q === 'credorRecebeu') add(`${v.f('Informa')} que ${v.f('recebeu')} integralmente o valor devido pela parte contrária, dando plena e geral quitação do débito, e ${ext}.`);
                else if (q === 'credorObrigacao') add(`${v.f('Informa')} que a obrigação determinada nos autos foi integralmente cumprida pela parte contrária, nada mais havendo a reclamar, e ${ext}.`);
                else if (q === 'devedorPagou') add(`${v.f('Informa')} que ${v.f('efetuou')} o pagamento integral do débito${pago}, conforme comprovante anexo, e ${ext}.`);
                else if (q === 'devedorParcela') add(`${v.f('Informa')} que ${v.f('efetuou')} o pagamento ${parc}${pago}, e ${v.f('requer')} a juntada do comprovante anexo.`);
                else if (q === 'devedorAtraso') {
                    add(`${v.f('Informa')} que, por dificuldades financeiras momentâneas, não ${v.f('pôde')} efetuar na data combinada o pagamento ${parc} e ${v.f('requer')} autorização para pagá-la até **${val('quit-nova-data') || '[nova data]'}**, sem a incidência da multa e do vencimento antecipado das demais parcelas.`);
                    add(`${v.f('Requer')} a intimação da parte credora para que se manifeste sobre o pedido.`);
                }
                else add(`${v.f('Informa')} que ${v.f('cumpriu')} integralmente a obrigação determinada nos autos, conforme comprovante anexo, e ${ext}.`);
                if ((q === 'devedorPagou' || q === 'devedorCumpriu') && chk('quit-restricoes')) add(`${v.f('Requer')}, ainda, o levantamento de eventuais penhoras, bloqueios e restrições realizados em seu nome em razão deste processo (SISBAJUD, RENAJUD, SERASAJUD e protesto).`);
                break;
            }
            case 'levantamento': {
                const valor = money(val('lev-valor'));
                add(`${v.f('Requer')} o levantamento do valor depositado nos autos${valor > 0 ? `, no importe de **${brl(valor)}**` : ''}, com a expedição de mandado de levantamento eletrônico em seu favor.`);
                if (radio('lev-forma') === 'banco') add(`${v.f('Informa')} que ${v.f('pretende')} realizar o levantamento diretamente na agência bancária.`);
                else add(`${v.f('Informa')}, para a transferência do valor, os seguintes dados bancários: ${bankTxt()}.`);
                const q = radio('lev-quit');
                if (q === 'quitacao') add(`Com o levantamento, ${v.f('dá')} plena e geral quitação do débito e ${v.f('requer')} a extinção do processo, nos termos do art. 924, II, do Código de Processo Civil.`);
                else if (q === 'saldo') add(`${v.f('Ressalva')} que o valor depositado não quita integralmente o débito, restando saldo remanescente${money(val('lev-saldo')) > 0 ? ` de ${brl(money(val('lev-saldo')))}` : ''}, pelo qual ${v.f('requer')} o prosseguimento da execução.`);
                break;
            }
            case 'descumprimentoObrigacao': {
                add(`${v.f('Informa')} que a parte contrária, embora regularmente intimada, **não cumpriu** a obrigação determinada ${val('obr-origem')}, consistente em: ${val('obr-desc').replace(/\.\s*$/, '') || '[descreva a obrigação descumprida]'}.`);
                const ped = [];
                if (chk('obr-intimar')) ped.push('a intimação da parte contrária para que cumpra imediatamente a obrigação, sob pena de multa diária');
                if (chk('obr-multa')) ped.push('a incidência da multa já fixada para o caso de descumprimento');
                if (chk('obr-majorar')) ped.push('a majoração da multa, por ter se mostrado insuficiente para compelir ao cumprimento');
                if (chk('obr-perdas')) ped.push('a conversão da obrigação em perdas e danos, nos termos do art. 52, V, da Lei nº 9.099/95');
                if (ped.length === 1) add(`Diante do descumprimento, ${v.f('requer')} ${ped[0]}.`);
                else if (ped.length) { add(`Diante do descumprimento, ${v.f('requer')}:`); listLines(ped).forEach(add); }
                break;
            }
            case 'impugnacao': {
                const m = val('imp-motivo'), valor = money(val('imp-valor'));
                if (m === 'excesso') add(`${v.f('Alega')} **excesso de execução**, uma vez que o valor cobrado é superior ao efetivamente devido${valor > 0 ? `, que ${v.f('entende')} ser de ${brl(valor)}` : ''}, pelos motivos a seguir:`);
                else if (m === 'pagamento') add(`${v.f('Alega')} que o débito cobrado **já foi pago**, conforme comprovante anexo, pelos motivos a seguir:`);
                else if (m === 'citacao') add(`${v.f('Alega')} a **nulidade da citação**, uma vez que não ${v.f('recebeu')} a citação e o processo correu sem o seu conhecimento, pelos motivos a seguir:`);
                add(val('imp-texto') || '[escreva a explicação da parte]');
                add(`Diante do exposto, ${v.f('requer')} o acolhimento da presente impugnação${chk('imp-suspender') ? ', com a suspensão dos atos de penhora e de levantamento de valores até a sua decisão' : ''}.`);
                break;
            }
            case 'contestacao':
                add(REPLICA(v, 'sua defesa')[0].replace(/ nos seguintes termos:$/, '.'));
                add(`Em sua defesa, ${v.f('alega')} o seguinte:`);
                break;
            case 'opcao2': {
                if ((document.querySelector('input[name="emenda-type"]:checked') || {}).value === 'incluir-parte') {
                    const polo = (document.querySelector('input[name="polo-type"]:checked') || {}).value || 'Ativo';
                    const parts = emendaParties();
                    add(`${v.f('Requer')} a inclusão da(s) parte(s) abaixo no polo ${polo.toLowerCase()} da ação:`);
                    parts.forEach(p => add(p));
                    if (!parts.length) add('[preencha os dados da parte a incluir]');
                }
                break;
            }
            case 'prazo': {
                const dias = parseInt($('prazo-dias').value, 10) || 30;
                let motivo = $('prazo-motivo').value;
                if (motivo === 'outro') motivo = $('prazo-motivo-outro').value.trim() || '[motivo]';
                const sobrest = (document.querySelector('input[name="prazo-tipo"]:checked') || {}).value === 'sobrestamento';
                add(sobrest ? `${v.f('Requer')} o sobrestamento do feito pelo prazo de **${dias} dias**, ${motivo}.` : `${v.f('Requer')} a concessão do prazo de **${dias} dias** ${motivo}.`);
                break;
            }
            case 'nomeacaoDefensoria': {
                const fim = val('nomeacao-fim');
                const para = { recurso: 'para a interposição de recurso contra a sentença', contrarrazoes: 'para a apresentação de contrarrazões ao recurso interposto pela parte contrária', defesa: 'para a apresentação de sua defesa', audiencia: 'para representá-la na audiência designada' }[fim] || 'que patrocine seus interesses no presente feito';
                add(`Declarando-se ${v.f('hipossuficiente')}, ${v.f('requer')} seja oficiada a Defensoria Pública do Estado para a nomeação de advogado(a) ${v.plural ? para.replace('representá-la', 'representá-las') : para}, por não ${v.f('possuir')} condições de arcar com os custos de advogado particular sem prejuízo ${v.f('do próprio sustento e de sua família')}.`);
                if (['recurso', 'contrarrazoes', 'defesa'].includes(fim)) add(`${v.f('Requer')}, ainda, a suspensão do prazo em curso até a efetiva nomeação.`);
                break;
            }
            case 'desistencia': {
                const d = radio('desist-tipo');
                if (d === 'parcial') add(`${v.f('Informa')} que não ${v.f('possui')} mais interesse no prosseguimento da ação em relação a ${val('desist-nome') ? `**${val('desist-nome').toUpperCase()}**` : '[nome da parte]'} e ${v.f('requer')} a homologação da desistência quanto a essa parte, com o prosseguimento do feito em relação às demais.`);
                else if (d === 'execucao') add(`${v.f('Informa')} que não ${v.f('possui')} mais interesse no prosseguimento da execução e ${v.f('requer')} a sua extinção, nos termos do art. 775 do Código de Processo Civil.`);
                else if (d === 'semBens') add(`${v.f('Informa')} que não ${v.plural ? 'localizaram' : 'localizou'} bens penhoráveis da parte executada e ${v.f('requer')} a extinção da execução, nos termos do art. 53, § 4º, da Lei nº 9.099/95, com a expedição de certidão de crédito em seu favor, para futura execução caso sejam localizados bens.`);
                else add(`${v.f('Informa')} que não ${v.f('possui')} mais interesse no prosseguimento da presente ação e ${v.f('requer')} a homologação da desistência, com a consequente extinção do processo, sem resolução do mérito, nos termos do art. 485, VIII, do Código de Processo Civil.`);
                break;
            }
            case 'indicacaoBens': {
                const m = medidas();
                if (m.length) { add(`Diante da ausência de pagamento do débito, ${v.f('requer')} o prosseguimento da execução com as seguintes medidas:`); listLines(m).forEach(add); }
                break;
            }
            case 'desbloqueioPenhora': {
                if (radio('desb-objeto') === 'veiculo') {
                    const k = val('desb-veiculo-motivo');
                    const txt = k === 'outro' ? (val('desb-veiculo-outro').replace(/\.\s*$/, '') || '[motivo]') : DESBLOQ_VEIC[k][1];
                    add(`${v.f('Requer')} a retirada da restrição lançada via RENAJUD sobre o veículo ${val('desb-veiculo') || '[veículo e placa]'}, uma vez que ${txt}.`);
                    break;
                }
                const k = val('desbloqueio-motivo'), valor = money(val('desb-valor'));
                const txt = k === 'outro' ? `são provenientes de **${val('desbloqueio-motivo-outro').replace(/\.\s*$/, '') || '[origem do valor]'}**, verba de natureza impenhorável, nos termos do art. 833 do Código de Processo Civil` : DESBLOQ[k][1];
                add(`${v.f('Requer')} o imediato desbloqueio dos valores penhorados em ${v.f('sua conta')}${val('desb-banco') ? ` (${val('desb-banco').replace(/^\d+\s*-\s*/, '')})` : ''}${valor > 0 ? `, no importe de ${brl(valor)}` : ''}, uma vez que ${txt}.`);
                if (chk('desb-urgencia')) add(`${v.f('Requer')}, ainda, a apreciação do pedido com urgência, por se tratar de valores indispensáveis à sua subsistência.`);
                break;
            }
            case 'opcao8':
                REPLICA(v).forEach(add);
                add(`${v.f('Informa')} que **NÃO** ${v.f('possui')} outras provas a produzir e ${v.f('requer')} o julgamento antecipado do feito, com a procedência da ação, nos termos da inicial.`);
                break;
            case 'opcao9':
                REPLICA(v).forEach(add);
                add(`${v.f('Informa')} que **${v.f('requer')} a produção das seguintes provas**:`);
                break;
            case 'descumprimento': {
                const s = solicitante(), c = contra();
                const pl = isPlural(s);
                const calc = lastCalc && lastCalc.type === 'agreement' ? lastCalc : null;
                const quando = calc ? parcelasNaoPagasTxt(calc) : 'da(s) parcela(s) de [data]';
                add(`${pl ? 'Comparecem' : 'Comparece'} ${s} e ${pl ? 'noticiam' : 'noticia'} o descumprimento do acordo ${pela(c)}, que ${isPlural(c) ? 'deixaram' : 'deixou'} de realizar o depósito ${quando}.`);
                const fase = (document.querySelector('input[name="exec-fase"]:checked') || {}).value === 'conhecimento' ? 'o início do cumprimento de sentença' : 'o reinício da execução';
                const multa = calc && calc.values.penaltyPercent > 0 ? ', com aplicação de multa pelo descumprimento' : '';
                add(`Diante do exposto, ${pl ? 'requerem' : 'requer'} ${fase}${multa} e atualização do débito, que totaliza a quantia de ${calc ? brl(calc.grandTotal) : '[valor do cálculo]'}, conforme cálculo anexo.`);
                execTail(pl, c);
                break;
            }
            case 'cumprimento': {
                const s = solicitante(), c = contra();
                const pl = isPlural(s);
                const calc = lastCalc && lastCalc.type === 'condemnation' ? lastCalc : null;
                add(`${pl ? 'Comparecem' : 'Comparece'} ${s} e ${pl ? 'requerem' : 'requer'} o **CUMPRIMENTO DE SENTENÇA** em face ${da(c)}, tendo em vista o trânsito em julgado da r. sentença.`);
                if (calc && calc.values.fine523) {
                    add(`O débito atualizado, já acrescido da multa de 10% prevista no art. 523, § 1º, do Código de Processo Civil, totaliza a quantia de ${brl(calc.grandTotal)}, conforme cálculo anexo.`);
                    execTail(pl, c);
                } else {
                    const val = calc ? brl(calc.values.subtotal) : '[valor do cálculo]';
                    const comMulta = calc ? brl(calc.values.withFine523) : '[valor com multa]';
                    add(`Assim, ${pl ? 'requerem' : 'requer'} a intimação ${da(c)} para que, no prazo de 15 dias, efetue o pagamento do débito, no importe de ${val}, conforme cálculo anexo, sob pena de acréscimo da multa de 10% prevista no art. 523, § 1º, do Código de Processo Civil, totalizando a quantia de ${comMulta}.`);
                    const m = medidas();
                    if (m.length) { add(`Não havendo pagamento, ${pl ? 'requerem' : 'requer'}, desde já, o prosseguimento da execução com as seguintes medidas:`); listLines(m).forEach(add); }
                }
                break;
            }
            default: break; // tipos de texto livre: só a introdução
        }
        return lines.join('\n');

        function execTail(pl, c) {
            const m = medidas();
            if ($('exec-intimacao').checked) {
                add(`${pl ? 'Requerem' : 'Requer'} a intimação ${da(c)} para que efetue o pagamento do débito no prazo de ${$('exec-intimacao-prazo').value} dias, sob pena de penhora.`);
                if (m.length) { add(`Não havendo pagamento, ${pl ? 'indicam' : 'indica'} as seguintes medidas para o prosseguimento da execução:`); listLines(m).forEach(add); }
            } else if (m.length) {
                add(`Para o prosseguimento da execução, ${pl ? 'indicam' : 'indica'} as seguintes medidas:`);
                listLines(m).forEach(add);
            }
        }
    };

    /** Outra parte do acordo (tipo "acordo"). */
    const acordoOutras = () => $$('.ac-parte-row').map(r => ({ name: r.querySelector('.ac-parte-name').value.trim().toUpperCase(), cpf: r.querySelector('.ac-parte-cpf').value.trim() })).filter(x => x.name);
    /** Quem recebe os pagamentos (titular padrão da conta): no acordo conjunto pode ser a outra parte. */
    const bankOwner = () => (manifestType() === 'acordo' && radio('ac-pagador') === 'solicitante' ? acordoOutras()[0] : getParties()[0]) || {};
    const bankTxt = () => {
        const first = bankOwner();
        const titular = (val('bank-titular') || first.name || '').toUpperCase();
        const cpf = val('bank-cpf') || first.cpf || '';
        const pix = manifestType() !== 'levantamento' ? val('bank-pix') : '';
        if (!val('bank-nome') && !val('bank-agencia') && !val('bank-conta') && !pix) return '[preencha os dados bancários]';
        return [titular ? `titular **${titular}**` : '', cpf ? `CPF/CNPJ nº ${cpf}` : '', val('bank-nome') ? `banco ${val('bank-nome')}` : '',
            val('bank-agencia') ? `agência nº ${val('bank-agencia')}` : '', val('bank-conta') ? `${val('bank-tipo')} nº ${val('bank-conta')}` : '', pix ? `chave PIX ${pix}` : ''].filter(Boolean).join(', ');
    };

    // ---------- condições de acordo (proposta, contraproposta e acordo conjunto) ----------
    /** Os campos de acordo aparecem na proposta, no acordo conjunto e na contraproposta. */
    const acordoAtivo = (t = manifestType()) => t === 'proposta' || t === 'acordo' || (t === 'respostaProposta' && radio('resp-tipo') === 'contra');
    /** A conta do credor só faz sentido quando o pagamento é direto (PIX) e quem preenche é o credor ou as duas partes. */
    const podeInformarConta = (t = manifestType()) => acordoAtivo(t) && val('prop-forma') === 'pix' && (t === 'acordo' || radio('prop-quem') === 'credor');
    const contaInformada = () => podeInformarConta() && chk('prop-banco');
    /** Valores e forma de pagamento do acordo: { total, n, desc, parcelado, bloq, integral, warn } ou null se não há valor. */
    const acordoDados = () => {
        const total = money(val('prop-total')), entrada = money(val('prop-entrada'));
        if (!(total > 0)) return null;
        const n = Math.max(1, Math.min(120, parseInt(val('prop-n'), 10) || 1));
        const bloq = val('prop-entrada-tipo') === 'bloqueado' && entrada > 0;
        if (bloq && entrada >= total) return { total, n: 1, bloq: true, integral: true, parcelado: false, desc: 'mediante o levantamento, em favor da parte credora, de igual quantia já bloqueada/depositada nestes autos' };
        const venc = val('prop-venc') || '[data do vencimento]';
        const forma = { deposito: 'mediante depósito judicial vinculado aos autos', boleto: 'mediante boleto bancário a ser emitido pela parte credora',
            pix: contaInformada() ? 'mediante transferência bancária/PIX para a conta da parte credora adiante indicada' : 'mediante transferência bancária/PIX diretamente à parte credora, em conta a ser por ela indicada' }[val('prop-forma')];
        const ent = entrada > 0 && entrada < total;
        const base = ent ? E.round2(total - entrada) : total;
        const dataEnt = val('prop-entrada-data');
        const prefix = !ent ? '' : (bloq ? `levantamento, em favor da parte credora, do valor de ${brl(entrada)}, já bloqueado/depositado nestes autos, e o saldo de ${brl(base)} `
            : `entrada de ${brl(entrada)}${dataEnt ? `, até ${dataEnt}` : ''}, e o saldo de ${brl(base)} `);
        let parc;
        if (n === 1) parc = `em parcela única, com vencimento em ${venc}`;
        else {
            const p = Math.floor(base / n * 100 + 1e-6) / 100;
            const last = E.round2(base - p * (n - 1));
            parc = `em ${n} parcelas mensais e sucessivas de ${brl(p)}${Math.abs(last - p) > 0.004 ? `, sendo a última de ${brl(last)}` : ''}, com vencimento da primeira em ${venc} e das demais no mesmo dia dos meses seguintes`;
        }
        const dv = E.parseDate(val('prop-venc')), de = ent && !bloq ? E.parseDate(dataEnt) : null;
        const warn = [];
        if (dv && dv < E.today()) warn.push('o 1º vencimento já passou');
        if (de && de < E.today()) warn.push('a data da entrada já passou');
        if (de && dv && de > dv) warn.push('a entrada vence depois da 1ª parcela');
        if (entrada >= total && !bloq) warn.push('a entrada é igual ou maior que o total (foi ignorada)');
        return { total, n, bloq: bloq && ent, integral: false, parcelado: n > 1 || ent, desc: `${prefix}${parc}, ${forma}`, warn };
    };
    /** Cláusulas acessórias: conta, sobra do bloqueio, multa/vencimento antecipado, outras condições e quitação. */
    const acordoClausulas = (d) => {
        const out = [];
        if (contaInformada() && !(d && d.integral)) out.push(`Os pagamentos deverão ser realizados na seguinte conta: ${bankTxt()}.`);
        if (d && d.bloq) out.push('Eventual valor bloqueado que exceda o montante acima será liberado em favor da parte devedora.');
        if (!(d && d.integral)) {
            const pct = parseFloat(val('prop-multa')) || 0, ant = chk('prop-antecipado') && !!d && d.parcelado;
            const quando = d && d.parcelado ? 'O atraso ou a falta de pagamento de qualquer parcela' : 'O atraso ou a falta de pagamento';
            if (pct > 0) out.push(`${quando} implicará multa de ${pct}% sobre o saldo devedor${ant ? ' e o vencimento antecipado das parcelas restantes' : ''}.`);
            else if (ant) out.push(`${quando} implicará o vencimento antecipado das parcelas restantes.`);
        }
        val('prop-outras').split('\n').map(l => l.trim()).filter(Boolean).forEach(l => out.push(/[.;!?]$/.test(l) ? l : l + '.'));
        if (chk('prop-quitacao')) out.push('Cumprido integralmente o acordo, o débito será considerado quitado, nada mais havendo a reclamar quanto ao objeto deste processo.');
        return out;
    };

    /** Parcelamento do art. 916 do CPC a partir do cálculo: entrada mínima de 30% e saldo em até 6 parcelas. */
    const dados916 = () => {
        if (!lastCalc || lastCalc.type !== 'condemnation' || !(lastCalc.grandTotal > 0)) return null;
        const total = lastCalc.grandTotal;
        const min = Math.ceil(total * 30 - 1e-6) / 100;
        const custom = money(val('p916-entrada'));
        const acima = custom > min && custom < total;
        const entrada = acima ? custom : min;
        const n = Math.max(1, Math.min(6, parseInt(val('p916-n'), 10) || 6));
        const saldo = E.round2(total - entrada);
        return { total, min, entrada, acima, n, saldo, parcela: E.round2(saldo / n), abaixo: custom > 0 && custom < min };
    };

    const enderecoTxt = () => {
        const g = (id) => $(id).value.trim();
        const parts = [];
        if (g('rua')) parts.push(`${g('rua')}${g('numero') ? `, nº ${g('numero')}` : ', s/nº'}${g('complemento') ? `, ${g('complemento')}` : ''}`);
        if (g('bairro')) parts.push(`bairro ${g('bairro')}`);
        if (g('cidade')) parts.push(`${g('cidade')}${g('estado') ? '/' + g('estado').toUpperCase() : ''}`);
        if (g('cep')) parts.push(`CEP ${g('cep')}`);
        return parts.join(', ');
    };

    // ---------- texto automático x editado ----------
    const bodyEl = $('manifest-content');
    const titleEl = $('termo-title');
    let autoBody = '';
    let autoTitle = '';
    let staleDismissed = false;
    let lastTokens = {};

    const norm = (s) => s.replace(/\r/g, '').trim();
    const isBodyManual = () => norm(bodyEl.value) !== norm(autoBody);
    const autoResize = () => {
        const y = window.scrollY;
        bodyEl.style.height = 'auto';
        bodyEl.style.height = Math.max(224, bodyEl.scrollHeight + 4) + 'px';
        if (window.scrollY !== y) window.scrollTo(0, y); // não deixa a página "pular" enquanto digita
    };
    const updateTextStatus = () => {
        const manual = isBodyManual();
        const chip = $('text-status');
        chip.textContent = manual ? 'editado por você' : 'automático';
        chip.className = 'chip ' + (manual ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700');
    };

    /** Valores do cálculo que aparecem no texto: são trocados mesmo no texto editado. */
    const currentTokens = () => {
        if (!lastCalc) return {};
        if (lastCalc.type === 'agreement') return { total: brl(lastCalc.grandTotal) };
        if (manifestType() === 'parcelamento916') { const d = dados916(); return d ? { total: brl(d.total), entrada: brl(d.entrada), saldo: brl(d.saldo), parcela: brl(d.parcela) } : {}; }
        return { total: brl(lastCalc.grandTotal), subtotal: brl(lastCalc.values.subtotal), with523: brl(lastCalc.values.withFine523) };
    };
    /**
     * Troca os valores antigos pelos novos no texto editado — só quando não há ambiguidade: se dois valores antigos eram
     * iguais e mudaram para valores diferentes, ou se o valor novo coincide com outro valor antigo (ex.: marcar a multa do
     * art. 523 faz o "total" virar o antigo "com multa"), não troca; o aviso amarelo cuida do caso.
     */
    const syncTokens = () => {
        const next = currentTokens();
        const olds = Object.values(lastTokens);
        const replaced = new Set();
        Object.keys(next).forEach(k => {
            const o = lastTokens[k], n = next[k];
            if (!o || !n || o === n || replaced.has(o)) return;
            const ambiguous = Object.keys(next).some(j => j !== k && lastTokens[j] === o && next[j] !== n) || olds.includes(n);
            if (!ambiguous && isBodyManual() && bodyEl.value.includes(o)) {
                bodyEl.value = bodyEl.value.split(o).join(n);
                autoBody = autoBody.split(o).join(n);
                replaced.add(o);
            }
        });
        lastTokens = next;
    };

    /**
     * Texto editado: as linhas que eram automáticas e mudaram nos campos (verbo no plural, CPF da parte incluída,
     * endereço, dias do prazo...) são atualizadas uma a uma, desde que o usuário não tenha mexido nelas.
     * Devolve true se o texto do usuário ficou em dia com o automático.
     */
    const syncChangedLines = (next) => {
        const oldLines = autoBody.split('\n'), newLines = next.split('\n');
        if (oldLines.length !== newLines.length) return false;
        const body = bodyEl.value.replace(/\r/g, '').split('\n');
        let ok = true;
        oldLines.forEach((ol, i) => {
            if (ol === newLines[i]) return;
            const at = body.findIndex(b => b.trim() === ol.trim());
            if (at === -1) { ok = false; return; }
            body[at] = newLines[i];
        });
        bodyEl.value = body.join('\n');
        return ok;
    };

    const refreshAutoText = ({ force = false, keepTitle = false } = {}) => {
        if (!isCalcType(manifestType()) || lastCalc) syncTokens();
        const next = buildBody();
        if (force || !isBodyManual()) {
            bodyEl.value = next;
            autoBody = next;
            staleDismissed = false;
            $('stale-banner').classList.add('hidden');
        } else if (norm(next) !== norm(autoBody)) {
            if (syncChangedLines(next)) { autoBody = next; $('stale-banner').classList.add('hidden'); }
            else if (!staleDismissed) {
                $('stale-calc-note').classList.toggle('hidden', !isCalcType(manifestType()));
                $('stale-banner').classList.remove('hidden'); // o banner oferece o texto novo; o do usuário fica intacto
            }
        }
        const nextTitle = typeTitle(manifestType());
        const customTitle = titleEl.value.trim() && titleEl.value.trim().toUpperCase() !== autoTitle;
        if ((force && !keepTitle) || !customTitle) titleEl.value = nextTitle;
        autoTitle = nextTitle;
        updateTextStatus();
        autoResize();
    };
    $('stale-apply').addEventListener('click', () => { refreshAutoText({ force: true, keepTitle: true }); toast('Texto automático aplicado.'); });
    $('stale-dismiss').addEventListener('click', () => { staleDismissed = true; $('stale-banner').classList.add('hidden'); });
    $('regen-text-btn').addEventListener('click', () => {
        if (isBodyManual() && !confirm('Refazer o texto a partir dos campos? As suas edições no texto serão perdidas.')) return;
        refreshAutoText({ force: true });
    });
    bodyEl.addEventListener('input', () => { updateTextStatus(); autoResize(); });
    $('copy-text-btn').addEventListener('click', async () => {
        const text = DocPDF.stripMarkup(bodyEl.value).replace(/ /g, ' ');
        try { await navigator.clipboard.writeText(text); }
        catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
        toast('Texto copiado.');
    });

    let autoTimer;
    const scheduleAutoText = () => { clearTimeout(autoTimer); autoTimer = setTimeout(() => refreshAutoText(), 250); };
    // Qualquer campo marcado com .auto-field (ou dentro de listas dinâmicas) refaz o texto automático
    const AUTO_SEL = '.auto-field, .auto-zone, #emenda-parte-list';
    $('manifest-app').addEventListener('input', (e) => { if (e.target.closest(AUTO_SEL)) { syncCond(); scheduleAutoText(); } });
    $('manifest-app').addEventListener('change', (e) => { if (e.target.closest(AUTO_SEL)) { syncCond(); scheduleAutoText(); } });

    const onCalcChanged = () => {
        sync916Hint();
        if (currentTab === 'manifest' && isCalcType(manifestType())) refreshAutoText();
    };

    // ---------- troca de tipo ----------
    let prevType = manifestType();
    const syncManifestCalcMount = () => {
        const t = manifestType();
        if (t === 'descumprimento') mountCalcPanel($('calc-mount-manifest'), 'agreement');
        else if (t === 'cumprimento') mountCalcPanel($('calc-mount-manifest'), 'condemnation');
        else if (t === 'parcelamento916') mountCalcPanel($('calc-mount-916'), 'condemnation');
    };
    /** Campos condicionais: data-show-if="campo=valor|valor" (campo = id de select/checkbox ['on'/'off'] ou name de rádio). */
    const fieldVal = (key) => { const el = $(key); return el ? (el.type === 'checkbox' ? (el.checked ? 'on' : 'off') : el.value) : radio(key); };
    const syncCond = () => {
        $$('[data-show-if]').forEach(el => { const [k, vals] = el.dataset.showIf.split('='); el.classList.toggle('hidden', !vals.split('|').includes(fieldVal(k))); });
        const t = manifestType();
        const ativo = acordoAtivo(t);
        $('acordo-fields').classList.toggle('hidden', !ativo);
        $('prop-quem-wrap').classList.toggle('hidden', t === 'acordo');
        $('prop-banco-wrap').classList.toggle('hidden', !podeInformarConta(t));
        const bank = (t === 'levantamento' && radio('lev-forma') === 'conta') || (t === 'respostaProposta' && radio('resp-tipo') === 'aceita' && chk('resp-banco')) || contaInformada();
        $('bank-block').classList.toggle('hidden', !bank);
        $('bank-pix-wrap').classList.toggle('hidden', t === 'levantamento');
        const d = ativo ? acordoDados() : null;
        $('prop-resumo').textContent = d ? `Resumo: ${d.desc.replace(/ /g, ' ')}.${d.warn && d.warn.length ? ` ⚠ Confira: ${d.warn.join('; ')}.` : ''}` : '';
        $('prop-resumo').classList.toggle('text-amber-700', !!(d && d.warn && d.warn.length));
        sync916Hint();
    };
    const sync916Hint = () => {
        const d = manifestType() === 'parcelamento916' ? dados916() : null;
        $('p916-resumo').textContent = !d ? 'Preencha o valor da execução acima para calcular a entrada e as parcelas.'
            : `Entrada ${d.acima ? '' : 'mínima (30%) '}de ${brl(d.entrada)} · saldo de ${brl(d.saldo)} em ${d.n} × ${brl(d.parcela)} (mais correção e juros de 1% ao mês).${d.abaixo ? ` ⚠ A entrada informada é menor que 30% (${brl(d.min)}): foi usado o mínimo.` : ''}`.replace(/ /g, ' ');
    };
    const hasProvas = (t) => t === 'opcao6' || t === 'opcao9' || t === 'contestacao';
    const updateManifestView = () => {
        const t = manifestType();
        const show = (id, on) => $(id).classList.toggle('hidden', !on);
        $$('[data-types]').forEach(el => el.classList.toggle('hidden', !el.dataset.types.split(' ').includes(t)));
        syncCond();
        $('contato-de').textContent = t === 'opcao4' ? '(da parte contrária)' : '';
        if (['juntada', 'ausencia', 'quitacao', 'desbloqueioPenhora', 'impugnacao', 'parcelamento916'].includes(t)) $('document-details').open = true;
        show('address-section', t === 'opcao3' || t === 'opcao4');
        $('name-address-field').style.display = t === 'opcao4' ? '' : 'none';
        show('emenda-section', t === 'opcao2');
        show('prazo-section', t === 'prazo');
        show('execucao-section', isExecType(t));
        show('fase-wrap', t === 'descumprimento');
        show('medidas-section', t === 'indicacaoBens' || isExecType(t));
        // art. 916: execução de título extrajudicial, sem a multa do art. 523
        const is916 = t === 'parcelamento916';
        if (is916 && $('fine-523').checked) $('fine-523').checked = false;
        $('fine-523').closest('label').style.display = is916 ? 'none' : '';
        show('extra-content-container', hasProvas(t));
        show('witness-details', hasProvas(t));
        if (t === 'opcao6' || t === 'opcao9') $('witness-details').open = true;
        syncIntimacaoVisibility();
        $('pdf-split').classList.toggle('hidden', !isCalcType(t));
        $('pdf-split').classList.toggle('flex', isCalcType(t));
        $('type-hint').textContent = TYPES[t].hint || '';
        syncManifestCalcMount();
        if (isCalcType(t)) recalc();
        updateActionTotals();
    };
    /** No cumprimento sem a multa do 523 o texto já pede a intimação (prazo legal de 15 dias): o controle não se aplica. */
    const syncIntimacaoVisibility = () => {
        const hide = manifestType() === 'cumprimento' && !$('fine-523').checked;
        $('exec-intimacao-row').classList.toggle('hidden', hide);
        $('exec-intimacao-row').classList.toggle('flex', !hide);
    };
    $('fine-523').addEventListener('change', syncIntimacaoVisibility);

    // ---------- busca de pedidos ----------
    const TYPE_INDEX = [...$('manifestation-type').options].map(o => ({ value: o.value, label: o.textContent.trim(), hay: noAccent(`${o.textContent} ${o.parentElement.label || ''} ${(TYPES[o.value] || {}).kw || ''}`) }));
    const renderTypeSearch = () => {
        const words = noAccent($('type-search').value).split(/\s+/).filter(w => w.length > 1);
        const box = $('type-search-results');
        const hits = words.length ? TYPE_INDEX.filter(x => words.every(w => x.hay.includes(w))).slice(0, 8) : [];
        box.classList.toggle('hidden', !words.length);
        box.innerHTML = !words.length ? '' : (hits.length
            ? `<div class="flex flex-wrap gap-2">${hits.map(h => `<button type="button" class="btn btn-soft btn-xs" data-type="${h.value}">${esc(h.label)}</button>`).join('')}</div>`
            : '<p class="hint">Nada encontrado: use "Manifestação (Genérica)" e escreva o pedido.</p>');
    };
    const pickType = (value) => {
        $('type-search').value = ''; renderTypeSearch();
        if ($('manifestation-type').value === value) return;
        $('manifestation-type').value = value;
        $('manifestation-type').dispatchEvent(new Event('change', { bubbles: true }));
    };
    $('type-search').addEventListener('input', renderTypeSearch);
    $('type-search').addEventListener('keydown', (e) => {
        const first = $('type-search-results').querySelector('[data-type]');
        if (e.key === 'Enter' && first) { e.preventDefault(); pickType(first.dataset.type); }
    });
    $('type-search-results').addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) pickType(b.dataset.type); });

    $('manifestation-type').addEventListener('change', () => {
        if (isBodyManual() && norm(bodyEl.value) !== norm(TYPES[prevType].intro(verbs())) &&
            !confirm('Trocar o tipo substitui o texto que você escreveu/editou. Continuar?')) {
            $('manifestation-type').value = prevType;
            return;
        }
        prevType = manifestType();
        updateManifestView();
        refreshAutoText({ force: true });
        if (['opcao1', 'opcao2', 'opcao5', 'contestacao'].includes(prevType)) {
            bodyEl.focus(); bodyEl.setSelectionRange(bodyEl.value.length, bodyEl.value.length);
        }
    });

    // Seções com campos que mostram/escondem outros
    $('prazo-motivo').addEventListener('change', () => $('prazo-motivo-outro').classList.toggle('hidden', $('prazo-motivo').value !== 'outro'));
    $('bens-outros-check').addEventListener('change', () => $('bens-outros-text').classList.toggle('hidden', !$('bens-outros-check').checked));
    $('exec-intimacao').addEventListener('change', () => $('exec-intimacao-prazo').classList.toggle('hidden', !$('exec-intimacao').checked));
    $('medidas-section').addEventListener('change', (e) => {
        if (e.target.classList.contains('individualizar-check')) {
            const input = e.target.closest('.medida-item').querySelector('.individualizar-input');
            input.classList.toggle('hidden', !e.target.checked);
            if (e.target.checked) input.focus();
        }
    });
    document.querySelectorAll('input[name="emenda-type"]').forEach(r => r.addEventListener('change', () => {
        const incluir = (document.querySelector('input[name="emenda-type"]:checked') || {}).value === 'incluir-parte';
        $('emenda-incluir-parte-section').classList.toggle('hidden', !incluir);
        $('polo-wrap').classList.toggle('hidden', !incluir);
        if (incluir && !$$('#emenda-parte-list .eparty').length) addEmendaParty();
    }));
    document.querySelectorAll('input[name="polo-type"]').forEach(r => r.addEventListener('change', () => {
        const passivo = (document.querySelector('input[name="polo-type"]:checked') || {}).value === 'Passivo';
        $$('#emenda-parte-list .ep-dob-wrap').forEach(w => w.classList.toggle('hidden', passivo));
        $$('#emenda-parte-list .ep-noaddr-wrap').forEach(w => w.classList.toggle('hidden', !passivo));
    }));

    // ---------- CEP (endereço) ----------
    const lookupCep = async (cep, fill) => {
        try {
            const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
            const d = await r.json();
            if (d.erro) { toast('CEP não encontrado - preencha o endereço manualmente.'); return; }
            fill(d);
        } catch (e) { toast('Não foi possível consultar o CEP agora - preencha manualmente.'); }
    };
    $('cep').addEventListener('input', () => {
        $('cep').value = maskCep($('cep').value);
        const cep = $('cep').value.replace(/\D/g, '');
        if (cep.length === 8) lookupCep(cep, (d) => {
            $('rua').value = d.logradouro || ''; $('bairro').value = d.bairro || ''; $('cidade').value = d.localidade || ''; $('estado').value = d.uf || '';
            $('numero').focus(); scheduleAutoText();
        });
    });

    // ---------- acordo conjunto: outra parte ----------
    const addAcordoParte = () => {
        const row = document.createElement('div');
        row.className = 'ac-parte-row flex gap-2';
        row.innerHTML = `
            <input class="ac-parte-name inp flex-[2] uppercase" placeholder="Nome completo / razão social" autocomplete="off">
            <input class="ac-parte-cpf inp flex-1 cpf-input" placeholder="CPF/CNPJ (opcional)" inputmode="numeric" autocomplete="off">
            <button type="button" class="ac-parte-remove btn btn-ghost btn-xs text-red-600" title="Remover">✕</button>`;
        $('ac-partes-list').appendChild(row);
        return row;
    };
    $('ac-add-parte').addEventListener('click', () => { addAcordoParte().querySelector('.ac-parte-name').focus(); scheduleAutoText(); });
    $('ac-partes-list').addEventListener('click', (e) => {
        if (!e.target.closest('.ac-parte-remove')) return;
        if ($$('.ac-parte-row').length > 1) e.target.closest('.ac-parte-row').remove();
        else $$('input', e.target.closest('.ac-parte-row')).forEach(i => { i.value = ''; });
        scheduleAutoText();
    });

    // ---------- emenda: incluir parte ----------
    const addEmendaParty = () => {
        const passivo = (document.querySelector('input[name="polo-type"]:checked') || {}).value === 'Passivo';
        const box = document.createElement('div');
        box.className = 'eparty p-3 border rounded-xl bg-white relative space-y-2';
        box.innerHTML = `
            <button type="button" class="ep-remove absolute top-2 right-2 btn btn-ghost btn-xs text-red-600" title="Remover parte">✕</button>
            <div class="grid grid-cols-1 md:grid-cols-6 gap-2 pr-8">
                <div class="md:col-span-3"><label class="lbl">Nome completo *</label><input class="ep-name inp inp-sm uppercase"></div>
                <div class="md:col-span-1"><label class="lbl">CPF/CNPJ</label><input class="ep-cpf inp inp-sm cpf-input" inputmode="numeric"></div>
                <div class="md:col-span-2"><label class="lbl">Estado civil</label><select class="ep-civil inp inp-sm"><option value="">-</option><option>solteiro(a)</option><option>casado(a)</option><option>em união estável</option><option>separado(a)</option><option>divorciado(a)</option><option>viúvo(a)</option></select></div>
                <div class="md:col-span-2"><label class="lbl">Profissão</label><input class="ep-prof inp inp-sm"></div>
                <div class="md:col-span-1"><label class="lbl">RG</label><input class="ep-rg inp inp-sm"></div>
                <div class="md:col-span-1"><label class="lbl">Órgão exp.</label><input class="ep-emitter inp inp-sm" placeholder="SSP/SP"></div>
                <div class="md:col-span-1 ep-dob-wrap ${passivo ? 'hidden' : ''}"><label class="lbl">Nascimento</label><input class="ep-dob inp inp-sm date-input" placeholder="DD/MM/AAAA"></div>
                <div class="md:col-span-1"><label class="lbl">Telefone</label><input class="ep-phone inp inp-sm phone-input" inputmode="tel"></div>
                <div class="md:col-span-2"><label class="lbl">E-mail</label><input class="ep-email inp inp-sm" type="email"></div>
                <div class="md:col-span-1"><label class="lbl">CEP</label><input class="ep-cep inp inp-sm" inputmode="numeric" maxlength="9"></div>
                <div class="md:col-span-3"><label class="lbl">Logradouro</label><input class="ep-street inp inp-sm"></div>
                <div class="md:col-span-1"><label class="lbl">Nº</label><input class="ep-number inp inp-sm"></div>
                <div class="md:col-span-1"><label class="lbl">Compl.</label><input class="ep-compl inp inp-sm"></div>
                <div class="md:col-span-2"><label class="lbl">Bairro</label><input class="ep-district inp inp-sm"></div>
                <div class="md:col-span-2"><label class="lbl">Cidade</label><input class="ep-city inp inp-sm"></div>
                <div class="md:col-span-1"><label class="lbl">UF</label><input class="ep-state inp inp-sm" maxlength="2"></div>
            </div>
            <label class="ep-noaddr-wrap ${passivo ? '' : 'hidden'} flex items-center gap-2 text-sm"><input type="checkbox" class="ep-noaddr chk"> Não tem o endereço desta parte (lugar incerto)</label>`;
        $('emenda-parte-list').appendChild(box);
        scheduleAutoText();
    };
    $('add-emenda-party-btn').addEventListener('click', addEmendaParty);
    $('emenda-parte-list').addEventListener('click', (e) => { if (e.target.closest('.ep-remove')) { e.target.closest('.eparty').remove(); scheduleAutoText(); } });
    $('emenda-parte-list').addEventListener('input', (e) => {
        if (!e.target.classList.contains('ep-cep')) return;
        e.target.value = maskCep(e.target.value);
        const cep = e.target.value.replace(/\D/g, '');
        const box = e.target.closest('.eparty');
        if (cep.length === 8) lookupCep(cep, (d) => {
            box.querySelector('.ep-street').value = d.logradouro || ''; box.querySelector('.ep-district').value = d.bairro || '';
            box.querySelector('.ep-city').value = d.localidade || ''; box.querySelector('.ep-state').value = d.uf || '';
            box.querySelector('.ep-number').focus(); scheduleAutoText();
        });
    });
    const emendaParties = () => {
        const passivo = (document.querySelector('input[name="polo-type"]:checked') || {}).value === 'Passivo';
        return $$('#emenda-parte-list .eparty').map(b => {
            const g = (c) => b.querySelector(c).value.trim();
            if (!g('.ep-name')) return null;
            let s = `**${g('.ep-name').toUpperCase()}**`;
            if (g('.ep-civil')) s += `, ${g('.ep-civil')}`;
            if (g('.ep-prof')) s += `, ${g('.ep-prof')}`;
            if (!passivo && g('.ep-dob')) s += `, nascido(a) em ${g('.ep-dob')}`;
            if (g('.ep-rg')) s += `, portador(a) do RG nº ${g('.ep-rg')}${g('.ep-emitter') ? ` - ${g('.ep-emitter').toUpperCase()}` : ''}`;
            if (g('.ep-cpf')) s += `, inscrito(a) no CPF/CNPJ sob o nº ${g('.ep-cpf')}`;
            if (passivo && b.querySelector('.ep-noaddr').checked) s += ', atualmente em lugar incerto e não sabido';
            else if (g('.ep-street') || g('.ep-city')) {
                const addr = [g('.ep-street') ? `${g('.ep-street')}${g('.ep-number') ? `, nº ${g('.ep-number')}` : ', s/nº'}${g('.ep-compl') ? `, ${g('.ep-compl')}` : ''}` : '',
                g('.ep-district') ? `bairro ${g('.ep-district')}` : '', g('.ep-city') ? `${g('.ep-city')}${g('.ep-state') ? '/' + g('.ep-state').toUpperCase() : ''}` : '', g('.ep-cep') ? `CEP ${g('.ep-cep')}` : ''].filter(Boolean).join(', ');
                s += `, residente e domiciliado(a) em ${addr}`;
            }
            if (g('.ep-phone')) s += `, telefone ${g('.ep-phone')}`;
            if (g('.ep-email')) s += `, e-mail ${g('.ep-email')}`;
            return s + '.';
        }).filter(Boolean);
    };

    // ---------- testemunhas ----------
    $('add-witness-btn').addEventListener('click', () => {
        if ($$('.witness-item').length >= 3) { toast('No Juizado, no máximo 3 testemunhas.'); return; }
        const box = document.createElement('div');
        box.className = 'witness-item p-3 border rounded-xl relative grid grid-cols-1 md:grid-cols-6 gap-2';
        box.innerHTML = `
            <button type="button" class="witness-remove absolute top-2 right-2 btn btn-ghost btn-xs text-red-600" title="Remover">✕</button>
            <div class="md:col-span-3 pr-8 md:pr-0"><label class="lbl">Nome completo</label><input class="witness-name inp inp-sm uppercase"></div>
            <div class="md:col-span-2"><label class="lbl">Documento (RG/CPF)</label><input class="witness-doc inp inp-sm"></div>
            <div class="md:col-span-1 flex items-end pb-1 md:pr-8"><label class="flex items-center gap-1 text-sm cursor-pointer" title="Marque se a testemunha precisa ser intimada pelo juízo (endereço obrigatório)"><input type="checkbox" class="witness-intimation chk"> Intimar</label></div>
            <div class="md:col-span-6"><label class="lbl witness-address-label">Endereço completo</label><input class="witness-address inp inp-sm"></div>`;
        $('witness-list').appendChild(box);
        box.querySelector('.witness-name').focus();
    });
    $('witness-list').addEventListener('click', (e) => { if (e.target.closest('.witness-remove')) e.target.closest('.witness-item').remove(); });
    $('witness-list').addEventListener('change', (e) => {
        if (!e.target.classList.contains('witness-intimation')) return;
        e.target.closest('.witness-item').querySelector('.witness-address-label').innerHTML = 'Endereço completo' + (e.target.checked ? ' <span class="text-red-500">*</span>' : '');
    });

    // ---------- documentos ----------
    const DOC_TYPES = ['RG/CPF', 'Comprovante de Residência', 'Comprovante de Pagamento/Depósito', 'Comprovante de Transferência/PIX', 'Extrato Bancário', 'Holerite/Comprovante de Benefício', 'Nota Fiscal', 'Conversas em WhatsApp', 'Foto/Print', 'Contrato/Termo de Adesão', 'Laudo/Atestado Médico', 'Boletim de Ocorrência', 'Orçamento', 'Fatura/Boleto', 'Protocolo de Atendimento', 'Declaração do Empregador', 'Matrícula do Imóvel', 'Documento do Veículo (CRLV)', 'Contrato Social/CCMEI', 'Carta de Preposição', 'Certidão de Óbito', 'Outro'];
    const addDocument = (type) => {
        const box = document.createElement('div');
        box.className = 'document-item p-3 border rounded-xl relative grid grid-cols-1 md:grid-cols-2 gap-2';
        box.innerHTML = `
            <button type="button" class="document-remove absolute top-2 right-2 btn btn-ghost btn-xs text-red-600" title="Remover">✕</button>
            <div class="pr-8 md:pr-0"><label class="lbl">Documento</label><select class="document-type inp inp-sm">${DOC_TYPES.map(t => `<option>${t}</option>`).join('')}</select>
                <input class="document-other-type inp inp-sm mt-1 hidden" placeholder="Qual documento?"></div>
            <div class="md:pr-8"><label class="lbl">Para comprovar (opcional)</label><input class="document-explanation inp inp-sm" placeholder="Ex.: os depósitos realizados"></div>`;
        $('document-list').appendChild(box);
        if (type) box.querySelector('.document-type').value = type;
        updateDocCount();
    };
    const updateDocCount = () => { const n = $$('.document-item').length; $('doc-count').textContent = n ? `(${n})` : '(nenhum)'; };
    $('add-document-btn').addEventListener('click', () => addDocument());
    $('document-list').addEventListener('click', (e) => { if (e.target.closest('.document-remove')) { e.target.closest('.document-item').remove(); updateDocCount(); } });
    $('document-list').addEventListener('change', (e) => {
        if (e.target.classList.contains('document-type')) e.target.closest('.document-item').querySelector('.document-other-type').classList.toggle('hidden', e.target.value !== 'Outro');
    });

    // =====================================================================
    // Montagem do documento e PDF
    // =====================================================================
    const buildManifestModel = () => {
        const t = manifestType();
        const parties = getParties();
        const names = parties.map(p => p.cpf ? `${p.name} (CPF/CNPJ ${p.cpf})` : p.name).join('; ') + (val('party-role') ? ` - ${val('party-role')}` : '');
        const body = [bodyEl.value.replace(/\r/g, '')];

        if (!$('extra-content-container').classList.contains('hidden') && $('extra-content').value.trim()) {
            if (t === 'contestacao') body.push(`${verbs().f('Requer')} a produção das seguintes provas:`);
            body.push($('extra-content').value.trim());
        }

        const witnesses = $$('.witness-item').map(w => ({
            name: w.querySelector('.witness-name').value.trim().toUpperCase(), doc: w.querySelector('.witness-doc').value.trim(),
            address: w.querySelector('.witness-address').value.trim(), intimar: w.querySelector('.witness-intimation').checked
        })).filter(w => w.name);
        if (!$('witness-details').classList.contains('hidden') && witnesses.length) {
            body.push('# ROL DE TESTEMUNHAS');
            witnesses.forEach((w, i) => body.push(`${i + 1}. **${w.name}**${w.doc ? `, portador(a) do documento nº ${w.doc}` : ''}${w.address ? `, residente em ${w.address}` : ''}.`));
            const intim = witnesses.filter(w => w.intimar).map(w => w.name);
            const v = verbs();
            const lista = intim.length > 1 ? `${intim.slice(0, -1).join(', ')} e ${intim[intim.length - 1]}` : intim[0];
            if (intim.length) {
                body.push(`${v.f('Requer')} a intimação pessoal ${intim.length > 1 ? 'das testemunhas' : 'da testemunha'} ${lista}.` +
                    (intim.length < witnesses.length ? ` ${witnesses.length - intim.length > 1 ? 'As demais comparecerão' : 'A outra testemunha comparecerá'} independentemente de intimação.` : ''));
            } else {
                body.push(`${witnesses.length > 1 ? 'As testemunhas comparecerão' : 'A testemunha comparecerá'} à audiência independentemente de intimação.`);
            }
        }

        const docs = $$('.document-item').map(d => {
            let type = d.querySelector('.document-type').value;
            if (type === 'Outro') type = d.querySelector('.document-other-type').value.trim();
            return { type, why: d.querySelector('.document-explanation').value.trim() };
        }).filter(d => d.type);
        if (docs.length) {
            body.push('# DOCUMENTOS QUE ACOMPANHAM A MANIFESTAÇÃO');
            docs.forEach(d => body.push(`- ${d.type}${d.why ? `: ${d.why}` : ''}.`));
        }

        let signatures = parties.map(p => p.name);
        if (t === 'opcao2' && (document.querySelector('input[name="emenda-type"]:checked') || {}).value === 'incluir-parte'
            && (document.querySelector('input[name="polo-type"]:checked') || {}).value === 'Ativo') {
            signatures = [...signatures, ...$$('#emenda-parte-list .ep-name').map(i => i.value.trim().toUpperCase()).filter(Boolean)];
        }
        if (t === 'acordo') signatures = [...signatures, ...acordoOutras().map(x => x.name)];
        return {
            header: CONFIG.juizo,
            meta: [`**Processo nº: ${processNumber()}**`, t === 'acordo'
                ? `**Partes: ${[...parties, ...acordoOutras()].map(x => x.cpf ? `${x.name} (CPF/CNPJ ${x.cpf})` : x.name).join('; ')}**`
                : `**${parties.length > 1 ? 'Solicitantes' : 'Solicitante'}: ${names}**`],
            title: `TERMO - ${(titleEl.value.trim() || typeTitle(t)).toUpperCase()}`,
            body: body.join('\n'),
            closing: 'Nestes termos, pede deferimento.',
            dateLine: `${CONFIG.cidade}, ${longDate(new Date())}.`,
            signatures: [...new Set(signatures)]
        };
    };

    const validateManifest = (kind) => {
        const problems = [];
        if (!processNumber()) problems.push(['process-number', 'o nº do processo']);
        if (!getParties().length) problems.push([$$('.party-name')[0], 'o nome do solicitante']);
        if (kind !== 'calc' && !norm(bodyEl.value)) problems.push(['manifest-content', 'o texto da petição']);
        if (isCalcType(manifestType()) && kind !== 'petition' && !lastCalc) problems.push([null, 'um cálculo válido (' + (calcMessage ? calcMessage.text : 'confira os dados do cálculo') + ')']);
        for (const w of $$('.witness-item')) {
            if (!$('witness-details').classList.contains('hidden') && w.querySelector('.witness-intimation').checked && !w.querySelector('.witness-address').value.trim()) {
                problems.push([w.querySelector('.witness-address'), `o endereço da testemunha ${w.querySelector('.witness-name').value.trim() || ''} (pediu intimação)`]);
            }
        }
        if (problems.length) {
            const [first] = problems;
            const el = typeof first[0] === 'string' ? $(first[0]) : first[0];
            if (el) { el.focus(); el.classList.add('ring-2', 'ring-red-400'); setTimeout(() => el.classList.remove('ring-2', 'ring-red-400'), 2500); }
            alert('Falta preencher:\n• ' + problems.map(p => p[1]).join('\n• '));
            return false;
        }
        const placeholders = kind === 'calc' ? null : bodyEl.value.match(/\[[a-zà-ú][^\]\n]{2,70}\]/g);
        if (placeholders && !confirm(`O texto ainda tem trechos a preencher: ${[...new Set(placeholders)].join(', ')}.\n\nGerar mesmo assim?`)) return false;
        if (isCalcType(manifestType()) && kind !== 'calc' && lastCalc && !bodyEl.value.includes(brl(lastCalc.grandTotal))
            && !(lastCalc.type === 'condemnation' && bodyEl.value.includes(brl(lastCalc.values.subtotal)))) {
            if (!confirm(`O valor do cálculo (${brl(lastCalc.grandTotal)}) não aparece no texto da petição. Gerar mesmo assim?`)) return false;
        }
        return true;
    };

    const newPdf = () => new window.jspdf.jsPDF('p', 'mm', 'a4');
    const fileDigits = () => processNumber().replace(/\D/g, '') || 'sem-numero';
    const calcMeta = () => ({ processNumber: processNumber(), parties: getParties().length ? `${manifestType() === 'parcelamento916' && currentTab === 'manifest' ? 'Executado(a)' : (getParties().length > 1 ? 'Exequentes' : 'Exequente')}: ${getParties().map(p => p.name).join('; ')}` : '' });

    /** kind: 'full' | 'petition' | 'calc' */
    const buildManifestPdf = (kind) => {
        const pdf = newPdf();
        let petPages = 0;
        const withCalc = isCalcType(manifestType()) && lastCalc && kind !== 'petition';
        if (kind !== 'calc') petPages = DocPDF.renderDocument(pdf, buildManifestModel());
        if (withCalc) { if (kind !== 'calc') pdf.addPage(); DocPDF.addDemonstrativo(pdf, lastCalc, calcMeta()); }
        const prefix = kind === 'calc' ? 'Calculo' : (isCalcType(manifestType()) && kind === 'full' ? 'Peticao_e_Calculo' : 'Manifestacao');
        return { pdf, name: `${prefix}_${fileDigits()}.pdf`, info: petPages ? `Petição em ${petPages} página${petPages > 1 ? 's' : ''}${withCalc ? ' + demonstrativo de cálculo' : ''}` : 'Demonstrativo de cálculo' };
    };

    let previewUrl = null;
    let previewDoc = null;
    const openPreview = (built) => {
        previewDoc = built;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(built.pdf.output('blob'));
        $('preview-frame').src = previewUrl + '#view=FitH';
        $('preview-info').textContent = `${built.info} · ${built.name}`;
        $('preview-modal').classList.remove('hidden');
    };
    const closePreview = () => { $('preview-modal').classList.add('hidden'); $('preview-frame').src = 'about:blank'; };
    $('preview-close').addEventListener('click', closePreview);
    $('preview-modal').addEventListener('click', (e) => { if (e.target === $('preview-modal')) closePreview(); });
    $('preview-download').addEventListener('click', () => { if (previewDoc) { previewDoc.pdf.save(previewDoc.name); markSaved(); } });

    $('preview-manifest-btn').addEventListener('click', () => { if (validateManifest('full')) openPreview(buildManifestPdf('full')); });
    $('generate-manifest-btn').addEventListener('click', () => { if (validateManifest('full')) { const b = buildManifestPdf('full'); b.pdf.save(b.name); markSaved(); } });
    $('pdf-only-petition').addEventListener('click', () => { if (validateManifest('petition')) { const b = buildManifestPdf('petition'); b.pdf.save(b.name); markSaved(); } });
    $('pdf-only-calc').addEventListener('click', () => { if (validateManifest('calc')) { const b = buildManifestPdf('calc'); b.pdf.save(b.name); } });

    // Calculadora: PDF só do cálculo e atalho para a petição
    const buildCalcPdf = () => {
        const pdf = newPdf();
        DocPDF.addDemonstrativo(pdf, lastCalc, calcMeta());
        return { pdf, name: `Calculo_${fileDigits()}.pdf`, info: 'Demonstrativo de cálculo' };
    };
    $('calc-preview-btn').addEventListener('click', () => { if (lastCalc) openPreview(buildCalcPdf()); });
    $('calc-pdf-btn').addEventListener('click', () => { if (lastCalc) { const b = buildCalcPdf(); b.pdf.save(b.name); } });
    $('calc-to-petition-btn').addEventListener('click', () => {
        const calcType = $('calc-type').value;
        const type = calcType === 'agreement' ? 'descumprimento' : 'cumprimento';
        const sel = $('manifestation-type');
        const changed = sel.value !== type;
        if (changed) {
            if (isBodyManual() && norm(bodyEl.value) !== norm(TYPES[sel.value].intro(verbs())) && !confirm('O texto que você editou no gerador será substituído. Continuar?')) return;
            sel.value = type; prevType = type;
        }
        calcTabType = calcType;
        setTab('manifest');
        updateManifestView();
        // mesmo tipo: preserva o texto editado (valores do cálculo são trocados sozinhos)
        refreshAutoText({ force: changed });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (!processNumber()) $('process-number').focus();
        else if (!getParties().length) $$('.party-name')[0].focus();
    });

    // =====================================================================
    // Limpar, proteção contra perda e atalhos
    // =====================================================================
    let savedSnapshot = null;
    const formSnapshot = () => $$('input, textarea, select').map(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value).join('|') + '#' + parcelState.map(s => `${s.paid}${s.payDate}${s.payValue}`).join(',');
    const markSaved = () => { savedSnapshot = formSnapshot(); };
    let pristine = null;
    window.addEventListener('beforeunload', (e) => {
        const snap = formSnapshot();
        if (snap !== pristine && snap !== savedSnapshot) { e.preventDefault(); e.returnValue = ''; }
    });

    const resetAll = () => {
        $$('#manifest-app input[type="text"], #manifest-app input:not([type]), #manifest-app input[type="email"], #manifest-app textarea, #calc-panel input:not([type]), #calc-panel input[type="text"], #calc-panel input[type="number"]').forEach(i => { i.value = i.defaultValue || ''; });
        procInputs.forEach(i => { i.value = ''; });
        $('parties-list').innerHTML = ''; addParty();
        $('ac-partes-list').innerHTML = ''; addAcordoParte();
        $('emenda-parte-list').innerHTML = ''; $('witness-list').innerHTML = ''; $('document-list').innerHTML = ''; updateDocCount();
        $('calc-rows').innerHTML = ''; addCalcRow();
        $('groups-list').innerHTML = ''; $('extras-list').innerHTML = '';
        $('prazo-dias').value = '30'; $('type-search').value = ''; renderTypeSearch();
        $('fine-523').checked = false; $('ag-last-different').checked = false; $('ag-last-value').classList.add('hidden');
        $('ag-interest').checked = true;
        document.querySelector('input[name="installment-mode"][value="regular"]').checked = true;
        $('regular-fields').classList.remove('hidden'); $('irregular-fields').classList.add('hidden');
        $('calc-final-date').value = fd(E.today());
        $$('.individualizar-input').forEach(i => i.classList.add('hidden'));
        $$('.individualizar-check').forEach(c => { c.checked = false; });
        $('bens-outros-check').checked = false; $('bens-outros-text').classList.add('hidden');
        $('exec-intimacao').checked = false; $('exec-intimacao-prazo').classList.add('hidden');
        // Todas as escolhas voltam ao padrão (selects, rádios e caixas), para o próximo atendimento não herdar nada
        $$('#manifest-app select, #calc-panel select').forEach(s => {
            const o = [...s.options].find(op => op.defaultSelected) || s.options[0];
            if (o) s.value = o.value;
        });
        $$('#manifest-app input[type="radio"], #manifest-app input[type="checkbox"], #calc-panel input[type="radio"], #calc-panel input[type="checkbox"]')
            .forEach(i => { i.checked = i.defaultChecked; });
        penaltySelect.value = String(store.get('penalty', 20)); if (!penaltySelect.value) penaltySelect.value = '20';
        const mr = document.querySelector(`input[name="ag-method"][value="${store.get('method', 'saldo')}"]`); if (mr) mr.checked = true;
        ['prazo-motivo-outro', 'emenda-incluir-parte-section', 'polo-wrap', 'ag-penalty-custom'].forEach(id => $(id).classList.add('hidden'));
        parcelState = []; schedule = [];
        refreshSchedule();
        $('manifestation-type').value = 'opcao1'; prevType = 'opcao1';
        updateManifestView();
        recalc();
        refreshAutoText({ force: true });
        pristine = formSnapshot(); savedSnapshot = null;
        window.scrollTo({ top: 0, behavior: 'smooth' });
        $('process-number').focus();
    };
    $('clear-manifest-btn').addEventListener('click', () => { if (confirm('Limpar todos os campos para um novo atendimento?')) resetAll(); });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !$('preview-modal').classList.contains('hidden')) closePreview();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            if (currentTab === 'manifest') $('preview-manifest-btn').click(); else $('calc-preview-btn').click();
        }
    });

    // =====================================================================
    // Inicialização
    // =====================================================================
    addParty();
    addCalcRow();
    updateDocCount();
    $('calc-final-date').value = fd(E.today());
    const savedMethod = store.get('method', 'saldo');
    const methodRadio = document.querySelector(`input[name="ag-method"][value="${savedMethod}"]`);
    if (methodRadio) methodRadio.checked = true;
    addAcordoParte();
    // multa padrão do acordo = a mesma lembrada pela calculadora de descumprimento
    { const o = [...$('prop-multa').options].find(x => x.value === String(store.get('penalty', 20))) || $('prop-multa').options[2]; o.defaultSelected = true; $('prop-multa').value = o.value; }
    // a barra de ações é fixa no rodapé: reserva no fim da página a altura real dela (no celular ela quebra em mais linhas)
    { const bar = $('action-bar'), fit = () => { $('page-wrap').style.paddingBottom = (bar.offsetHeight + 24) + 'px'; }; fit(); if (window.ResizeObserver) new ResizeObserver(fit).observe(bar); window.addEventListener('resize', fit); }
    // link direto para um pedido: /manifest/#parcelamento916, /manifest/#acordo ...
    const hashType = decodeURIComponent(location.hash.slice(1));
    if (TYPES[hashType]) { $('manifestation-type').value = hashType; prevType = hashType; }
    if (location.hash === '#calculadora') setTab('calc', { fromHash: true });
    else setTab('manifest', { fromHash: true });
    updateManifestView();
    refreshAutoText({ force: true });
    pristine = formSnapshot();
    loadIndices();
});
