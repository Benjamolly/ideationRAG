<script>
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';

    let ideasData = $state([]);
    let isLoading = $state(true);

    // Sorting & Filtering State
    let sortCol = $state('created_at');
    let sortAsc = $state(false);
    let filters = $state({
        problem_area: '', lever_text: '', hypothesis_text: '',
        direction_title: '', idea_text: '', status: '', result: ''
    });

    // Side Panel State
    let activeIdea = $state(null);
    let isSaving = $state(false);

    onMount(async () => {
        await loadTableData();
    });

    async function loadTableData() {
        isLoading = true;

        try {
            // 1. Fetch all accepted Ideas
            const { data: ideas, error: ideasErr } = await supabase
                .from('ideas')
                .select('*')
                .eq('selected', true);
               
            if (ideasErr) throw ideasErr;
            if (!ideas || ideas.length === 0) {
                ideasData = [];
                isLoading = false;
                return;
            }

            // 2. Extract unique IDs to fetch parent context
            const sessionIds = [...new Set(ideas.map(i => i.session_id).filter(Boolean))];
            const directionIds = [...new Set(ideas.map(i => i.direction_id).filter(Boolean))];

            // 3. Fetch Directions to get Lever & Hypothesis IDs
            const { data: directions } = await supabase
                .from('directions')
                .select('id, title, hypothesis_id, lever_id')
                .in('id', directionIds);

            const hypothesisIds = [...new Set(directions?.map(d => d.hypothesis_id).filter(Boolean))];
            const leverIds = [...new Set(directions?.map(d => d.lever_id).filter(Boolean))];

            // 4. Fetch the final text layers in parallel
            const [sessions, hypotheses, levers] = await Promise.all([
                supabase.from('sessions').select('id, problem_area').in('id', sessionIds),
                supabase.from('hypotheses').select('id, hypothesis_text').in('id', hypothesisIds),
                supabase.from('session_levers').select('id, lever').in('id', leverIds)
            ]);

            // 5. Create quick lookups
            const dirMap = Object.fromEntries(directions?.map(d => [d.id, d]) || []);
            const sessMap = Object.fromEntries(sessions.data?.map(s => [s.id, s]) || []);
            const hypMap = Object.fromEntries(hypotheses.data?.map(h => [h.id, h]) || []);
            const levMap = Object.fromEntries(levers.data?.map(l => [l.id, l]) || []);

            // 6. Stitch everything together!
            ideasData = ideas.map(idea => {
                const dir = dirMap[idea.direction_id] || {};
                const hyp = hypMap[dir.hypothesis_id] || {};
                const lev = levMap[dir.lever_id] || {};
                const sess = sessMap[idea.session_id] || {};

                return {
                    ...idea,
                    problem_area: sess.problem_area || 'Unknown Problem',
                    direction_title: dir.title || 'Unknown Direction',
                    hypothesis_text: hyp.hypothesis_text || 'Unknown Hypothesis',
                    lever_text: lev.lever ? lev.lever.split(' - ')[0] : 'Unknown Lever',
                    status: idea.status || 'Pending',
                    result: idea.result || 'Unknown'
                };
            });

        } catch (error) {
            console.error("Failed to load table data:", error);
            alert("Error loading test results.");
        } finally {
            isLoading = false;
        }
    }

    // Reactive filtering and sorting
    let displayIdeas = $derived(() => {
        // Apply Filters
        let result = ideasData.filter(idea => {
            return Object.entries(filters).every(([col, filterValue]) => {
                if (!filterValue) return true;
                const cellValue = String(idea[col] || '').toLowerCase();
                return cellValue.includes(filterValue.toLowerCase());
            });
        });

        // Apply Sorting
        result.sort((a, b) => {
            let valA = a[sortCol] || '';
            let valB = b[sortCol] || '';
           
            if (typeof valA === 'string') valA = valA.toLowerCase();
            if (typeof valB === 'string') valB = valB.toLowerCase();

            if (valA < valB) return sortAsc ? -1 : 1;
            if (valA > valB) return sortAsc ? 1 : -1;
            return 0;
        });

        return result;
    });

    function toggleSort(column) {
        if (sortCol === column) {
            sortAsc = !sortAsc;
        } else {
            sortCol = column;
            sortAsc = true;
        }
    }

    // --- SIDE PANEL ACTIONS ---
    function openPanel(idea) {
        // Clone object so we don't accidentally save while typing
        activeIdea = { ...idea };
    }

    function closePanel() {
        activeIdea = null;
    }

    async function saveTestResult() {
        isSaving = true;
        try {
            const { error } = await supabase
                .from('ideas')
                .update({
                    status: activeIdea.status,
                    result: activeIdea.result,
                    result_notes: activeIdea.result_notes
                })
                .eq('id', activeIdea.id);

            if (error) throw error;

            // Update local state instantly to avoid a full re-fetch
            const index = ideasData.findIndex(i => i.id === activeIdea.id);
            if (index !== -1) {
                ideasData[index].status = activeIdea.status;
                ideasData[index].result = activeIdea.result;
                ideasData[index].result_notes = activeIdea.result_notes;
            }

            closePanel();
        } catch (error) {
            console.error("Error saving results:", error);
            alert("Failed to save the update.");
        } finally {
            isSaving = false;
        }
    }
</script>

<div class="w-full max-w-[1400px] mx-auto bg-slate-900 p-4 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in fade-in duration-500 relative overflow-hidden">
   
    <div class="mb-6 border-b border-slate-800 pb-4">
        <h2 class="text-3xl font-bold text-teal-300 mb-2">Test Results Database</h2>
        <p class="text-slate-400 text-sm">Track the outcomes and learnings from every generated idea.</p>
    </div>

    {#if isLoading}
        <div class="flex justify-center items-center py-20">
            <p class="text-teal-400 font-bold animate-pulse">Loading Experiment Data...</p>
        </div>
    {:else if ideasData.length === 0}
        <div class="p-12 rounded-xl border border-slate-800 border-dashed text-center">
            <p class="text-slate-500">No ideas have been accepted into the database yet.</p>
        </div>
    {:else}
        <div class="w-full overflow-x-auto rounded-xl border border-slate-700 bg-slate-950 pb-2">
            <table class="w-full text-left border-collapse min-w-[1200px]">
                <thead>
                    <tr class="bg-slate-900/80 text-slate-300 border-b border-slate-700">
                        {#snippet tableHeader(label, key)}
                            <th class="p-4 align-top w-48">
                                <div class="flex flex-col gap-2">
                                    <button onclick={() => toggleSort(key)} class="font-bold text-xs uppercase tracking-wider hover:text-teal-300 flex items-center justify-between w-full text-left transition-colors">
                                        {label}
                                        <span class="text-slate-500">{sortCol === key ? (sortAsc ? '▲' : '▼') : '↕'}</span>
                                    </button>
                                    <input type="text" bind:value={filters[key]} placeholder="Filter..." class="w-full bg-slate-950 text-slate-300 text-xs px-2 py-1.5 rounded border border-slate-700 focus:border-teal-400 focus:ring-0" />
                                </div>
                            </th>
                        {/snippet}

                        {@render tableHeader("Status", "status")}
                        {@render tableHeader("Result", "result")}
                        {@render tableHeader("Idea", "idea_text")}
                        {@render tableHeader("Problem Area", "problem_area")}
                        {@render tableHeader("Lever", "lever_text")}
                        {@render tableHeader("Hypothesis", "hypothesis_text")}
                        {@render tableHeader("Direction", "direction_title")}
                       
                        <th class="p-4 align-top w-24">
                            <button onclick={() => toggleSort("created_at")} class="font-bold text-xs uppercase tracking-wider hover:text-teal-300 text-left w-full transition-colors">
                                Date {sortCol === 'created_at' ? (sortAsc ? '▲' : '▼') : ''}
                            </button>
                        </th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-800/60">
                    {#each displayIdeas() as idea}
                        <tr onclick={() => openPanel(idea)} class="hover:bg-slate-800/50 cursor-pointer transition-colors group">
                           
                            <td class="p-4 align-top">
                                <span class="px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider {idea.status === 'Live' ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-slate-800 text-slate-400 border border-slate-700'}">
                                    {idea.status}
                                </span>
                            </td>
                           
                            <td class="p-4 align-top">
                                <span class="px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider {idea.result === 'Winner' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' : idea.result === 'Loser' ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-slate-800 text-slate-400 border border-slate-700'}">
                                    {idea.result}
                                </span>
                            </td>

                            <td class="p-4 align-top"><p class="text-sm font-medium text-teal-100 line-clamp-3 group-hover:text-teal-300 transition-colors">{idea.idea_text}</p></td>
                            <td class="p-4 align-top"><p class="text-xs text-slate-400 line-clamp-2">{idea.problem_area}</p></td>
                            <td class="p-4 align-top"><p class="text-xs text-slate-400 line-clamp-2">{idea.lever_text}</p></td>
                            <td class="p-4 align-top"><p class="text-xs text-slate-400 line-clamp-2">{idea.hypothesis_text}</p></td>
                            <td class="p-4 align-top"><p class="text-xs text-slate-400 line-clamp-2">{idea.direction_title}</p></td>
                            <td class="p-4 align-top whitespace-nowrap"><p class="text-xs text-slate-500 font-mono">{new Date(idea.created_at).toLocaleDateString()}</p></td>
                        </tr>
                    {/each}
                   
                    {#if displayIdeas().length === 0}
                        <tr><td colspan="8" class="text-center p-8 text-slate-500">No ideas match your filters.</td></tr>
                    {/if}
                </tbody>
            </table>
        </div>
    {/if}

    {#if activeIdea}
        <div class="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-40 transition-opacity" onclick={closePanel}></div>
       
        <div class="fixed inset-y-0 right-0 w-full md:w-[450px] bg-slate-900 border-l border-slate-700 shadow-2xl z-50 flex flex-col animate-in slide-in-from-right duration-300">
           
            <div class="p-6 border-b border-slate-800 flex justify-between items-center bg-slate-950">
                <h3 class="text-xl font-bold text-teal-300">Update Test Result</h3>
                <button onclick={closePanel} class="text-slate-500 hover:text-white text-2xl leading-none">&times;</button>
            </div>

            <div class="p-6 overflow-y-auto flex-grow space-y-6">
               
                <div class="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-4">
                    <div>
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Target Idea</p>
                        <p class="text-sm text-slate-200">{activeIdea.idea_text}</p>
                    </div>
                    <div class="pt-3 border-t border-slate-800">
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Direction</p>
                        <p class="text-xs text-slate-400">{activeIdea.direction_title}</p>
                    </div>
                    <div class="pt-3 border-t border-slate-800">
                        <p class="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Hypothesis</p>
                        <p class="text-xs text-slate-400">{activeIdea.hypothesis_text}</p>
                    </div>
                </div>

                <div>
                    <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Test Status</label>
                    <select bind:value={activeIdea.status} class="w-full bg-slate-950 text-white rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4">
                        <option value="draft">Draft</option>
                        <option value="live">Live</option>
                        <option value="complete">Completed</option>
                    </select>
                </div>

                <div>
                    <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Result status</label>
                    <select bind:value={activeIdea.result} class="w-full bg-slate-950 text-white rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4">
                        <option value="win"> Win </option>
                        <option value="loss"> Loss </option>
                        <option value="inconclusive"> Inconclusive </option>
                    </select>
                </div>

                <div>
                    <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Result Notes & Learnings</label>
                    <textarea bind:value={activeIdea.result_notes} rows="6" placeholder="What did we learn from this test? Why did it win or lose?" class="w-full bg-slate-950 text-slate-200 placeholder-slate-600 rounded-lg border-slate-700 focus:border-teal-400 py-3 px-4 text-sm leading-relaxed"></textarea>
                </div>

            </div>

            <div class="p-6 border-t border-slate-800 bg-slate-950 flex justify-end gap-3">
                <button onclick={closePanel} class="px-6 py-2.5 rounded-lg text-sm font-bold text-slate-400 hover:text-slate-200 transition-colors">Cancel</button>
                <button onclick={saveTestResult} disabled={isSaving} class="px-8 py-2.5 rounded-lg text-sm font-bold bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50 transition-colors shadow-sm">
                    {isSaving ? 'Saving...' : 'Save Updates'}
                </button>
            </div>
           
        </div>
    {/if}
</div>
