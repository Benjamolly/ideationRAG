<script>
    import { env } from '$env/dynamic/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';

    let { onSessionSelected } = $props();

    let sessions = $state([]);
    let isLoading = $state(true);
   
    // Modal & Form State
    let showModal = $state(false);
    let modalMode = $state('create'); // 'create' or 'edit'
    let editSessionId = $state(null);
   
    let problemArea = $state('');
    let productArea = $state('');
    let behaviouralSignals = $state('');
    let isSubmitting = $state(false);

    onMount(async () => {
        await loadRecentSessions();
    });

    async function loadRecentSessions() {
        isLoading = true;
       
        const { data: sessionData } = await supabase
            .from('sessions')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(10);

        if (!sessionData || sessionData.length === 0) {
            sessions = [];
            isLoading = false;
            return;
        }

        const sessionIds = sessionData.map(s => s.id);

        const [levers, hypotheses, directions, ideas] = await Promise.all([
            supabase.from('session_levers').select('session_id').in('session_id', sessionIds),
            supabase.from('hypotheses').select('session_id').in('session_id', sessionIds),
            supabase.from('directions').select('session_id').in('session_id', sessionIds),
            supabase.from('ideas').select('session_id').in('session_id', sessionIds)
        ]);

        const hasId = (arr, id) => arr?.data?.some(item => item.session_id === id);

        sessions = sessionData.map(s => {
            let stage = "Problem defined";
            if (hasId(ideas, s.id)) stage = "Ideas generated";
            else if (hasId(directions, s.id)) stage = "Directions generated";
            else if (hasId(hypotheses, s.id)) stage = "Hypotheses generated";
            else if (hasId(levers, s.id)) stage = "Levers identified";

            return {
                ...s,
                stage_reached: stage,
                last_updated: s.updated_at || s.created_at
            };
        });

        isLoading = false;
    }

    function openCreateModal() {
        modalMode = 'create';
        editSessionId = null;
        problemArea = '';
        productArea = '';
        behaviouralSignals = '';
        showModal = true;
    }

    function openEditModal(session, event) {
        event.stopPropagation(); // Prevents the card click from triggering navigation
        modalMode = 'edit';
        editSessionId = session.id;
        problemArea = session.problem_area || '';
        productArea = session.product_area || '';
        behaviouralSignals = session.behavioural_signals || '';
        showModal = true;
    }

    async function deleteSession(id, event) {
        event.stopPropagation(); // Prevents the card click from triggering navigation
        if (!confirm("Are you sure you want to delete this session and all its data?")) return;
       
        try {
            await supabase.from('sessions').delete().eq('id', id);
            await loadRecentSessions();
        } catch (error) {
            console.error("Delete Error:", error);
            alert("Failed to delete the session.");
        }
    }

    async function submitSession() {
        if (!problemArea || !productArea || !behaviouralSignals ) {
            alert("Please fill in all fields.");
            return;
        }
       
        isSubmitting = true;

        if (modalMode === 'create') {
            const payload = {
                problem_area: problemArea,
                product_area: productArea,
                behavioural_signals: behaviouralSignals
            };

            try {
                const response = await fetch(String(env.PUBLIC_N8N_SESSION_CREATE), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (!response.ok) throw new Error("Failed to create session in n8n.");
               
                const data = await response.json();
                const sessionId = Array.isArray(data) ? data[0]?.session_id : data?.session_id;

                if (sessionId) {
                    onSessionSelected(sessionId);
                } else {
                    alert("Session ID missing from n8n response.");
                }
            } catch (error) {
                console.error("Creation error:", error);
                alert("Failed to start session.");
            }
        } else if (modalMode === 'edit') {
            try {
                await supabase.from('sessions')
                    .update({
                        problem_area: problemArea,
                        product_area: productArea,
                        behavioural_signals: behaviouralSignals,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', editSessionId);
               
                showModal = false;
                await loadRecentSessions();
            } catch (error) {
                console.error("Edit error:", error);
                alert("Failed to update session.");
            }
        }

        isSubmitting = false;
    }
</script>

<div class="w-full max-w-6xl mx-auto bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in fade-in duration-500">
   
    <div class="flex justify-between items-end mb-8 pb-6 border-b border-slate-800">
        <div>
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Ideation Hub</h2>
            <p class="text-slate-400 text-sm">Resume recent work or start a new problem definition.</p>
        </div>
        <button onclick={openCreateModal} class="bg-gradient-to-r from-teal-500 to-cyan-600 hover:from-teal-400 hover:to-cyan-500 text-slate-950 font-extrabold py-3 px-6 rounded-xl shadow-lg transition-all text-sm flex items-center gap-2">
            ✨ Start New Session
        </button>
    </div>

    {#if isLoading}
        <p class="text-slate-500 text-center py-12">Loading recent sessions...</p>
    {:else if sessions.length === 0}
        <div class="p-12 rounded-xl border border-slate-800 border-dashed text-center">
            <p class="text-slate-500">No sessions found. Start by defining a new problem.</p>
        </div>
    {:else}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            {#each sessions as session}
                <div role="button" tabindex="0" onkeydown={(e) => { if(e.key === 'Enter') onSessionSelected(session.id); }} onclick={() => onSessionSelected(session.id)} class="text-left bg-slate-950 hover:bg-slate-900 p-6 rounded-xl border border-slate-700 hover:border-teal-500/50 shadow-sm transition-all group flex flex-col h-full cursor-pointer focus:outline-none focus:ring-2 focus:ring-teal-500">
                   
                    <div class="flex justify-between items-start mb-4">
                        <span class="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-800 text-teal-400 border border-slate-700">
                            Stage reached: {session.stage_reached}
                        </span>
                       
                        <div class="flex items-center gap-2 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onclick={(e) => openEditModal(session, e)} class="text-slate-400 hover:text-teal-400 p-1.5 rounded hover:bg-slate-800 transition-colors" title="Edit Session">
                                ✏️
                            </button>
                            <button onclick={(e) => deleteSession(session.id, e)} class="text-slate-400 hover:text-red-400 p-1.5 rounded hover:bg-slate-800 transition-colors" title="Delete Session">
                                🗑️
                            </button>
                        </div>
                    </div>

                    <div class="mb-4 flex-grow">
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Problem Area</p>
                        <p class="text-slate-200 font-medium text-sm md:text-base line-clamp-2">{session.problem_area || 'Untitled Problem'}</p>
                    </div>

                    <div class="border-t border-slate-800/60 pt-4 mt-auto flex justify-between items-end">
                        <div>
                            <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Product Area</p>
                            <p class="text-slate-400 text-sm group-hover:text-teal-300 transition-colors">{session.product_area || 'N/A'}</p>
                        </div>
                        <span class="text-xs text-slate-600 font-medium font-mono">
                            {new Date(session.last_updated).toLocaleDateString()}
                        </span>
                    </div>
                </div>
            {/each}
        </div>
    {/if}

    {#if showModal}
        <div class="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div class="bg-slate-900 border border-slate-700 p-8 rounded-2xl w-full max-w-2xl shadow-2xl animate-in zoom-in-95 duration-200">
                <div class="flex justify-between items-center mb-6">
                    <h3 class="text-2xl font-bold text-teal-300">{modalMode === 'create' ? 'Define the Problem' : 'Edit Problem Context'}</h3>
                    <button onclick={() => showModal = false} class="text-slate-500 hover:text-slate-300 text-xl font-bold">&times;</button>
                </div>
               
                <div class="space-y-5">
                    <div>
                        <label class="block text-sm font-bold text-slate-300 mb-2">Problem Area</label>
                        <input bind:value={problemArea} type="text" placeholder="What specific problem are we trying to solve?" class="w-full bg-slate-950 text-white rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4" />
                    </div>
                    <div>
                        <label class="block text-sm font-bold text-slate-300 mb-2">Product Area</label>
                        <input bind:value={productArea} type="text" placeholder="e.g. Checkout flow, Homepage..." class="w-full bg-slate-950 text-white rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4" />
                    </div>
                    <div>
                        <label class="block text-sm font-bold text-slate-300 mb-2">Behavioural Signals</label>
                        <textarea bind:value={behaviouralSignals} rows="3" placeholder="What data/signals lead us to this problem?" class="w-full bg-slate-950 text-white rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4"></textarea>
                    </div>
                </div>

                <div class="mt-8 flex justify-end gap-4">
                    <button onclick={() => showModal = false} class="text-slate-400 hover:text-slate-200 font-bold py-3 px-6">Cancel</button>
                    <button onclick={submitSession} disabled={isSubmitting} class="bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold py-3 px-8 rounded-xl shadow-md transition-all flex items-center gap-2">
                        {isSubmitting ? 'Saving...' : (modalMode === 'create' ? 'Start Ideating' : 'Save Changes')}
                    </button>
                </div>
            </div>
        </div>
    {/if}
</div>
