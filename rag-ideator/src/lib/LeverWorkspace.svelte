<script>
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';
   
    let { sessionId, onEndSession, onLeverSelected } = $props();

    // Core State
    let savedLevers = $state([]);
    let problemName = $state('Loading problem context...');
    let productArea = $state('');

    // Svelte 5 Derived State: Automatically keeps the UI sorted by priority!
    let sortedLevers = $derived([...savedLevers].sort((a, b) => a.priority - b.priority));

    // Editing State
    let editingItem = $state(null);  
    let editString = $state('');    
    let editPriority = $state(2);

    // New Lever Form State
    let newLeverText = $state('');
    let newPriority = $state(2); // Default to Medium
    let isSaving = $state(false);

    let hypothesisCounts = $state({});

    
    onMount(async () => {
        // Fetch Context
        const { data: sessionData } = await supabase
            .from('sessions')
            .select('problem_area, product_area')
            .eq('id', sessionId)
            .single();
           
        if (sessionData) {
            problemName = sessionData.problem_area || 'Unknown Problem';
            productArea = sessionData.product_area || 'Unknown Product Area';
        }

        await fetchSavedLevers();
    });

    async function fetchSavedLevers() {
        const { data: levData } = await supabase
            .from('session_levers')
            .select('*')
            .eq('session_id', sessionId);
           
        if (levData) savedLevers = levData;
        else savedLevers = [];

        // 2. NEW: Fetch just the lever_ids from the Hypotheses table to count them
        const { data: hypData } = await supabase
            .from('hypotheses')
            .select('lever_id')
            .eq('session_id', sessionId)
            .eq('selected',true);

        if (hypData) {
            const counts = {};
            // Loop through all hypotheses and tally them up by lever_id
            hypData.forEach(hyp => {
                if (hyp.lever_id) {
                    counts[hyp.lever_id] = (counts[hyp.lever_id] || 0) + 1;
                }
            });
            hypothesisCounts = counts;
        }
    }
    

    // --- DIRECT CRUD ACTIONS ---

    async function saveLever() {
        if (!newLeverText.trim()) return;
        isSaving = true;

        try {
            const { error } = await supabase
                .from('session_levers')
                .insert([{
                    session_id: sessionId,
                    lever: newLeverText,
                    priority: newPriority,
                }]);

            if (error) throw error;

            newLeverText = '';
            newPriority = 2;
           
            // Refresh list to trigger the reactive sort
            await fetchSavedLevers();
        } catch (error) {
            console.error("Save Error:", error);
            alert("Failed to save the lever.");
        } finally {
            isSaving = false;
        }
    }

    function startEditing(lev) {
        editingItem = lev.id;
        editString = lev.lever;
        editPriority = lev.priority || 2; // Fallback to 2 if legacy data has no priority
    }

    async function updateLever(id) {
        if (!editString.trim()) return;
        try {
            const { error } = await supabase
                .from('session_levers')
                .update({ lever: editString, priority: editPriority })
                .eq('id', id);
               
            if (error) throw error;
           
            editingItem = null;
            await fetchSavedLevers();
        } catch (error) {
            console.error("Update Error:", error);
            alert("Failed to update lever.");
        }
    }

    async function deleteLever(id) {
        if (!confirm("Are you sure you want to delete this lever? This may break downstream hypotheses.")) return;
        try {
            const { error } = await supabase
                .from('session_levers')
                .delete()
                .eq('id', id);
               
            if (error) throw error;
            await fetchSavedLevers();
        } catch (error) {
            console.error("Delete Error:", error);
            alert("Failed to delete lever.");
        }
    }
</script>

<div class="w-full max-w-6xl mx-auto bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in slide-in-from-right-8 duration-500">
   
    <div class="flex justify-between items-start mb-8 pb-6 border-b border-slate-800">
        <div class="w-full">
            <button onclick={onEndSession} class="text-sm font-bold text-slate-400 hover:text-teal-400 transition-colors flex items-center gap-1 mb-4">
                &larr; Back to Hub
            </button>
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Identify Strategic Levers</h2>
           
            <div class="bg-slate-950 border border-slate-800 p-5 rounded-xl mt-4 max-w-4xl w-full shadow-inner flex flex-col md:flex-row gap-4">
                <div class="flex-1">
                    <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Problem Area</p>
                    <p class="text-teal-300 font-semibold text-sm">{problemName}</p>
                </div>
                <div class="flex-1 border-t md:border-t-0 md:border-l border-slate-800/60 pt-4 md:pt-0 md:pl-4">
                    <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Product Area</p>
                    <p class="text-slate-300 font-medium text-sm">{productArea}</p>
                </div>
            </div>
        </div>
    </div>
    <div class="bg-teal-900/10 border border-teal-500/30 rounded-xl p-5 mb-8 flex gap-4 items-start shadow-sm">
        <div class="mt-0.5 text-teal-400">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>
        </div>
        <div>
            <h4 class="text-teal-400 font-bold text-sm mb-1">How to write a Strategic Lever</h4>
            <p class="text-slate-300 text-sm leading-relaxed">
                A Lever is the broad, thematic area you want to attack to solve the problem (e.g., <strong>Trust</strong>, <strong>Friction</strong>, or <strong>Price Perception</strong>). It should not be a specific feature yet. Every Lever you define here will act as a container for your downstream Hypotheses.
            </p>
        </div>
    </div>
    <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 mb-8 shadow-sm">
        <label for="newLeverText" class="block text-sm font-bold text-slate-300 mb-3">Add a Lever</label>
       
        <div class="flex flex-col md:flex-row gap-4 mb-4">
            <div class="flex-grow">
                <textarea id="newLeverText" bind:value={newLeverText} rows="2" placeholder="e.g., Increase Trust & Credibility..." class="w-full bg-slate-900 text-white placeholder-slate-600 rounded-lg border border-slate-700 shadow-sm focus:border-teal-400 focus:ring-1 focus:ring-teal-400 py-3 px-4 outline-none transition-all"></textarea>
            </div>
            <div class="w-full md:w-40 shrink-0">
                <select bind:value={newPriority} class="w-full bg-slate-900 text-slate-300 rounded-lg border border-slate-700 py-3 px-4 focus:border-teal-400 outline-none h-full cursor-pointer">
                    <option value={1}>P1 - High</option>
                    <option value={2}>P2 - Medium</option>
                    <option value={3}>P3 - Low</option>
                </select>
            </div>
        </div>
       
        <div class="flex justify-end">
            <button onclick={saveLever} disabled={isSaving || !newLeverText.trim()} class="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 disabled:opacity-50 font-bold py-3 px-8 rounded-lg shadow-sm transition-colors">
                {isSaving ? 'Saving...' : 'Save Lever'}
            </button>
        </div>
    </div>

    <div>
        <h3 class="text-xl font-bold text-slate-300 mb-6 border-b border-slate-800 pb-2">Identified Levers</h3>
        {#if sortedLevers.length === 0}
            <div class="p-8 rounded-xl border border-slate-800 border-dashed text-center">
                <p class="text-slate-500">No levers identified yet.</p>
            </div>
        {:else}
            <div class="grid grid-cols-1 gap-4">
                {#each sortedLevers as lev}
                    <div class="bg-slate-950 rounded-xl border border-slate-700 shadow-md group transition-all duration-200 hover:border-teal-500/50">
                       
                        <div class="p-6 flex flex-col md:flex-row gap-4 items-start md:items-center">
                            <div class="flex-grow flex flex-col w-full">
                               
                                {#if editingItem === lev.id}
                                    <div class="flex flex-col sm:flex-row gap-2 mb-3">
                                        <select bind:value={editPriority} class="bg-slate-900 text-slate-300 rounded border border-slate-700 p-2 text-sm outline-none focus:border-teal-400">
                                            <option value={1}>P1 - High</option>
                                            <option value={2}>P2 - Med</option>
                                            <option value={3}>P3 - Low</option>
                                        </select>
                                        <textarea bind:value={editString} rows="2" class="w-full bg-slate-900 text-white rounded-lg border-teal-500/50 py-2 px-3 font-medium outline-none"></textarea>
                                    </div>
                                    <div class="flex gap-2">
                                        <button onclick={() => updateLever(lev.id)} class="text-xs bg-teal-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-500 shadow-sm">Save</button>
                                        <button onclick={() => editingItem = null} class="text-xs bg-slate-800 text-slate-300 px-4 py-2 rounded-lg font-bold hover:bg-slate-700">Cancel</button>
                                    </div>
                                {:else}
                                    <div class="flex justify-between items-start gap-4">
                                        <div class="flex items-start gap-4">
                                            <span class="mt-0.5 shrink-0 inline-flex items-center justify-center px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wider
                                                {lev.priority === 1 ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
                                                 lev.priority === 2 ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                                                 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}">
                                                P{lev.priority || 2}
                                            </span>
                                           
                                            <div class="flex flex-col gap-2">
                                                <p class="whitespace-pre-wrap text-slate-200 leading-relaxed font-medium text-base">{lev.lever}</p>
                                               
                                                <div class="flex items-center gap-1.5 w-fit bg-slate-800/80 text-slate-400 px-2 py-1 rounded-md text-[11px] font-bold border border-slate-700">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
                                                    {hypothesisCounts[lev.id] || 0} Hypotheses
                                                </div>
                                            </div>
                                        </div>
                                        
                                        <div class="flex items-center gap-2 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                            <button onclick={() => startEditing(lev)} class="text-slate-400 hover:text-teal-400 text-sm font-bold px-2 py-1 rounded hover:bg-slate-800 transition-colors">
                                                Edit
                                            </button>
                                            <button onclick={() => deleteLever(lev.id)} class="text-slate-400 hover:text-red-400 text-sm font-bold px-2 py-1 rounded hover:bg-slate-800 transition-colors">
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                   
                                {/if}

                            </div>
                           
                            <div class="w-full md:w-auto mt-4 md:mt-0 pt-4 md:pt-0 border-t border-slate-800 md:border-none shrink-0">
                                <button onclick={() => onLeverSelected(lev)} class="w-full bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 hover:border-teal-500 py-3 px-6 rounded-lg font-bold text-sm shadow-sm transition-all whitespace-nowrap">
                                     Hypotheses &rarr;
                                </button>
                            </div>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>