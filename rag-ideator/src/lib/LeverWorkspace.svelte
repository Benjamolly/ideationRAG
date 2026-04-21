<script>
    import { env } from '$env/dynamic/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';
   
    let { sessionId, onEndSession, onLeverSelected } = $props();

    let savedLevers = $state([]);
    let problemName = $state('Loading problem context...');
    let productArea = $state('');

    // Editing State
    let editingItem = $state(null);  
    let editString = $state('');    

    let manualText = $state('');
    let isSavingManual = $state(false);
    let isGenerating = $state(false);
    let aiGeneratedItems = $state([]);
    let isSavingAI = $state(false);
    let generationError = $state('');

    onMount(async () => {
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
            .eq('session_id', sessionId)
            .order('created_at', { ascending: false });
           
        if (levData) {
            savedLevers = levData;
        } else {
            savedLevers = [];
        }
    }

    async function generateAILevers() {
        isGenerating = true;
        generationError = '';
        aiGeneratedItems = [];
       
        const payload = { session_id: sessionId };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_LEVER_GENERATE), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            const rawData = await response.json();
            const data = Array.isArray(rawData) ? rawData[0] : rawData;
            const rawOutput = data?.output || "";
           
            if (rawOutput) {
                aiGeneratedItems = rawOutput.split('###').map(item => item.trim()).filter(item => item.length > 0);
            } else {
                generationError = "AI generated text not found.";
            }
        } catch (error) {
            console.error("AI Generation Error:", error);
            generationError = "Failed to communicate with the AI Brain.";
        } finally {
            isGenerating = false;
        }
    }

    async function saveLever(textToSave, isManual, itemIndex = null) {
        if (isManual) isSavingManual = true;
        else isSavingAI = true;

        const payload = {
            step: "lever",
            session_id: sessionId,
            item_text: textToSave,
            source: isManual ? 'user' : 'generated',
            selected: true
        };

        try {
            const response = await fetch(String(env.PUBLIC_N8N_ADD_ITEM), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            if (isManual) manualText = '';
            else if (itemIndex !== null) {
                aiGeneratedItems = aiGeneratedItems.filter((_, i) => i !== itemIndex);
            }
           
            await fetchSavedLevers();
        } catch (error) {
            console.error("Save Error:", error);
            alert("Failed to save the lever.");
        } finally {
            isSavingManual = false;
            isSavingAI = false;
        }
    }

    // --- CRUD ACTIONS ---
    function startEditing(lev) {
        editingItem = lev.id;
        editString = lev.lever;
    }

    async function updateLever(id) {
        if (!editString.trim()) return;
        try {
            await supabase.from('session_levers').update({ lever: editString }).eq('id', id);
            editingItem = null;
            await fetchSavedLevers();
        } catch (error) {
            console.error("Update Error:", error);
            alert("Failed to update lever.");
        }
    }

    async function deleteLever(id) {
        if (!confirm("Are you sure you want to delete this lever? This may break downstream items.")) return;
        try {
            await supabase.from('session_levers').delete().eq('id', id);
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
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Identify Behavioral Levers</h2>
           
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

    <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 mb-8 shadow-sm">
        <label for="manualText" class="block text-sm font-bold text-slate-300 mb-3">Add a Lever</label>
        <textarea id="manualText" bind:value={manualText} rows="2" placeholder="e.g., Social Proof - showing how many others bought..." class="w-full bg-slate-900 text-white placeholder-slate-600 rounded-lg border-slate-700 shadow-sm focus:border-teal-400 py-3 px-4 mb-4"></textarea>
       
        <div class="flex flex-col sm:flex-row justify-between items-center gap-4">
            <button onclick={generateAILevers} disabled={isGenerating} class="w-full sm:w-auto text-teal-400 hover:text-teal-300 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-2 py-2 px-4 rounded-lg hover:bg-slate-900">
                {#if isGenerating}
                    <svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                    Extracting Signals...
                {:else}
                    ✨ Suggest AI Levers
                {/if}
            </button>
            <button onclick={() => saveLever(manualText, true)} disabled={isSavingManual || !manualText} class="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 disabled:opacity-50 font-bold py-3 px-8 rounded-lg shadow-sm">
                {isSavingManual ? 'Saving...' : 'Save Lever'}
            </button>
        </div>
        {#if generationError}
            <p class="text-red-400 mt-4 text-sm font-semibold">{generationError}</p>
        {/if}
    </div>

    {#if aiGeneratedItems.length > 0}
        <div class="mb-12 bg-slate-900/50 p-6 rounded-xl border border-slate-800/50">
            <p class="text-sm font-bold text-teal-400 flex items-center gap-2 border-b border-slate-800 pb-3 mb-6">
                <span>✨</span> AI Proposals (Edit before saving)
            </p>
            <div class="space-y-6">
                {#each aiGeneratedItems as item, index}
                    <div class="bg-slate-900 border border-slate-700 p-4 rounded-xl shadow-md relative transition-all">
                        <textarea bind:value={aiGeneratedItems[index]} rows="2" class="w-full bg-slate-950 text-teal-50 rounded-lg border-teal-500/30 focus:border-teal-400 py-3 px-4 mb-4 font-medium"></textarea>
                       
                        <div class="flex justify-end gap-3">
                            <button onclick={() => aiGeneratedItems = aiGeneratedItems.filter((_, i) => i !== index)} class="bg-transparent hover:bg-red-500/10 text-slate-400 hover:text-red-400 border border-slate-700 font-semibold py-2 px-4 rounded-lg text-sm">Discard</button>
                            <button onclick={() => saveLever(aiGeneratedItems[index], false, index)} class="bg-teal-600 hover:bg-teal-500 text-white font-bold py-2 px-6 rounded-lg text-sm">Accept & Save</button>
                        </div>
                    </div>
                {/each}
            </div>
            <div class="flex justify-center mt-6 pt-4 border-t border-slate-800/50">
                 <button onclick={() => aiGeneratedItems = []} class="text-slate-500 hover:text-slate-300 text-sm font-medium">Clear AI suggestions</button>
            </div>
        </div>
    {/if}

    <div>
        <h3 class="text-xl font-bold text-slate-300 mb-6 border-b border-slate-800 pb-2">Identified Levers</h3>
        {#if savedLevers.length === 0}
            <div class="p-8 rounded-xl border border-slate-800 border-dashed text-center">
                <p class="text-slate-500">No levers identified yet.</p>
            </div>
        {:else}
            <div class="grid grid-cols-1 gap-4">
                {#each savedLevers as lev}
                    <div class="bg-slate-950 rounded-xl border border-slate-700 shadow-md group transition-all duration-200 hover:border-teal-500/50">
                       
                        <div class="p-6 flex flex-col md:flex-row gap-4 items-start md:items-center">
                            <div class="flex-grow flex flex-col w-full">
                               
                                {#if editingItem === lev.id}
                                    <textarea bind:value={editString} rows="3" class="w-full bg-slate-900 text-white rounded-lg border-teal-500/50 py-2 px-3 mb-2 font-medium"></textarea>
                                    <div class="flex gap-2">
                                        <button onclick={() => updateLever(lev.id)} class="text-xs bg-teal-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-teal-500 shadow-sm">Save</button>
                                        <button onclick={() => editingItem = null} class="text-xs bg-slate-800 text-slate-300 px-4 py-2 rounded-lg font-bold hover:bg-slate-700">Cancel</button>
                                    </div>
                                {:else}
                                    <div class="flex justify-between items-start">
                                        <p class="whitespace-pre-wrap text-slate-200 leading-relaxed font-medium pr-4 text-base">{lev.lever}</p>
                                       
                                        <div class="flex items-center gap-2 opacity-100 md:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                            <button onclick={() => startEditing(lev)} class="text-slate-400 hover:text-teal-400 p-1.5 rounded hover:bg-slate-800 transition-colors" title="Edit Lever">
                                                ✏️
                                            </button>
                                            <button onclick={() => deleteLever(lev.id)} class="text-slate-400 hover:text-red-400 p-1.5 rounded hover:bg-slate-800 transition-colors" title="Delete Lever">
                                                🗑️
                                            </button>
                                        </div>
                                    </div>
                                   
                                    <div class="mt-3 flex items-center gap-2">
                                        <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider {lev.source === 'user' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-purple-500/10 text-purple-400 border border-purple-500/20'}">
                                            {lev.source || 'Unknown'}
                                        </span>
                                    </div>
                                {/if}

                            </div>
                           
                            <div class="w-full md:w-auto mt-4 md:mt-0 pt-4 md:pt-0 border-t border-slate-800 md:border-none shrink-0">
                                <button onclick={() => onLeverSelected(lev)} class="w-full bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-600 hover:border-teal-500 py-3 px-6 rounded-lg font-bold text-sm shadow-sm transition-all whitespace-nowrap">
                                    🔬 Hypotheses
                                </button>
                            </div>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>