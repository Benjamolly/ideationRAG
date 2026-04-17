<script>
    import { PUBLIC_N8N_KNOWLEDGE_INGEST } from '$env/static/public';
    import { supabase } from '$lib/supabaseClient';
    import { onMount } from 'svelte';

    const CATEGORIES = [
        "Our product details",
        "Competitor analysis",
        "Regulatory",
        "Compliance",
        "User research"
    ];

    const TEMPLATES = {
        "Our product details": `## Feature or Component Name\nProvide a high-level summary of what this part of the product is and its primary goal.\n\n## Functional Logic\nExplain exactly how it works. Use "If/Then" logic where possible so the AI understands the rules governing the feature.\n\n## User Journey Impact\nDescribe where this fits in the user's path (e.g., Results page, after the demands & needs statement).\n\n## Known Issues and Friction\nList specific bugs, high drop-off points, or common user complaints related to this feature.\n\n## Technical Constraints\nMention any legacy code issues, third-party API dependencies, or speed limitations.`,
       
        "Competitor analysis": `## Competitor Name & Feature\nWhich competitor are we looking at and which specific part of their journey?\n\n## Page Structure and Hierarchy\nHow do they lay out information? Mention what is "above the fold" versus hidden in menus.\n\n## Key Differentiators\nWhat do they do differently or better than GoCompare? Focus on unique selling points (USPs).\n\n## Value Proposition\nHow do they frame the benefit to the user? (e.g., "Cheapest prices" vs. "Best coverage").\n\n## Potential Learnings\nSpecific elements worth testing or adapting for our own roadmap.`,
       
        "Regulatory": `## Regulatory Requirement Name\nWhat is the specific rule or piece of legislation (e.g., Consumer Duty, IDD)?\n\n## Mandatory Disclosures\nWhat text MUST be shown to the user, and exactly where in the journey must it appear?\n\n## Impact on User Choice\nDoes this regulation limit how we can present choices or default options (e.g., banning pre-ticked boxes)?\n\n## Deadline and Scope\nWhen does this apply and which products (Home, Auto, Pet) does it affect?\n\n## Non-Compliance Risks\nWhat happens if we get this wrong? (e.g., "Fines," "Journey must be paused").`,
       
        "Compliance": `## Compliance Standard or Policy\nThe name of the internal GoCompare policy or legal standard.\n\n## Approved Marketing Claims\nSpecific phrases or "proof points" that have been legally vetted for use in UI/UX copy.\n\n## Data Privacy and Consent\nHow we must handle user data at this specific stage of the journey.\n\n## Prohibited UX Patterns\nSpecific "Dark Patterns" or designs that our legal team has flagged as off-limits.\n\n## Audit Requirements\nWhat data or screenshots do we need to log to prove we followed this policy?`,
       
        "User research": `## Research Cohort and Goal\nWho was interviewed (e.g., "First-time buyers") and what were we trying to learn?\n\n## User Pain Points\nSpecific things that confused, frustrated, or stopped the user during the task.\n\n## Mental Models\nHow does the user *think* insurance works in this context? (e.g., "Users believe higher excess always means better service").\n\n## Key Verbatim Quotes\nDirect quotes from users that capture their emotional state or specific misunderstandings.\n\n## Behavioural Observations\nWhat did they actually *do*? (e.g., "Users ignored the 'More Info' button 80% of the time").`
    };

    let activeCategory = $state(CATEGORIES[0]);
    let knowledgeItems = $state([]);
    let isLoading = $state(false);

    // CRUD State
    let isEditing = $state(false);
    let isSaving = $state(false);
    let currentItem = $state({ id: null, title: '', content: '', category: '' });

    onMount(async () => {
        await loadKnowledge();
    });

    // Re-fetch when category changes in list view
    $effect(() => {
        if (activeCategory && !isEditing) {
            loadKnowledge();
        }
    });

    async function loadKnowledge() {
        isLoading = true;
        const { data, error } = await supabase
            .from('knowledge_base')
            .select('*')
            .eq('category', activeCategory)
            .order('updated_at', { ascending: false });

        if (!error && data) knowledgeItems = data;
        isLoading = false;
    }

    function openEditor(item = null) {
        if (item) {
            // Editing existing document (keep existing content)
            currentItem = {
                id: item.id,
                title: item.title,
                content: item.content,
                category: item.category
            };
        } else {
            // New document (pre-fill with template)
            currentItem = {
                id: null,
                title: '',
                content: TEMPLATES[activeCategory] || '',
                category: activeCategory
            };
        }
        isEditing = true;
    }

    function closeEditor() {
        isEditing = false;
        currentItem = { id: null, title: '', content: '', category: '' };
    }

    function handleCategoryDropdownChange() {
        // If this is a brand new document, swap the template when they change the dropdown
        if (!currentItem.id) {
            currentItem.content = TEMPLATES[currentItem.category] || '';
        }
    }

     async function saveKnowledge() {
        if (!currentItem.category) return alert("Please select a category.");
        if (!currentItem.title) return alert("Please provide a document title.");
        if (!currentItem.content) return alert("Please provide the markdown content.");

        isSaving = true;

        const payload = {
            category: currentItem.category,
            title: currentItem.title,
            content: currentItem.content,
            updated_at: new Date().toISOString()
        };

        let savedDocId = currentItem.id;

        try {
            // 1. SAVE THE PARENT DOC TO SUPABASE FIRST
            if (savedDocId) {
                const { error } = await supabase.from('knowledge_base').update(payload).eq('id', savedDocId);
                if (error) throw error;
            } else {
                payload.created_at = new Date().toISOString();
               
                const { data, error } = await supabase.from('knowledge_base').insert([payload]).select();
                if (error) throw error;
                if (data && data.length > 0) {
                    savedDocId = data[0].id;
                } else {
                    throw new Error("No ID returned from database after insert.");
                }
            }

            // 2. TELL N8N TO CHUNK AND EMBED IN THE BACKGROUND
            if (PUBLIC_N8N_KNOWLEDGE_INGEST) {
                // Fire and forget - we don't await this so the UI doesn't freeze
                fetch(PUBLIC_N8N_KNOWLEDGE_INGEST, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        doc_id: savedDocId,
                        category: payload.category,
                        title: payload.title,
                        content: payload.content
                    })
                }).catch(err => console.error("Webhook trigger failed:", err));
            }

            // 3. UPDATE THE UI INSTANTLY
            activeCategory = currentItem.category;
            closeEditor();
            await loadKnowledge();

        } catch (error) {
            console.error("Save Error Details:", error);
            alert(`Database Error: ${error.message || error.details || 'Unknown error'}`);
        } finally {
            isSaving = false;
        }
    }


    async function deleteKnowledge(id) {
        if (!confirm("Are you sure you want to delete this document?")) return;
        await supabase.from('knowledge_base').delete().eq('id', id);
        await loadKnowledge();
    }
</script>

<div class="w-full max-w-6xl mx-auto bg-slate-900 p-6 md:p-8 rounded-2xl shadow-2xl border border-slate-700 animate-in fade-in duration-500">
    <div class="flex justify-between items-end mb-8 pb-6 border-b border-slate-800">
        <div>
            <h2 class="text-3xl font-bold text-teal-300 mb-2">Knowledge Base</h2>
            <p class="text-slate-400 text-sm">Manage context for the RAG brain.</p>
        </div>
        {#if !isEditing}
            <button onclick={() => openEditor()} class="bg-teal-600 hover:bg-teal-500 text-white font-bold py-2.5 px-6 rounded-lg shadow-sm transition-all text-sm flex items-center gap-2">
                ➕ Add Document
            </button>
        {/if}
    </div>

    {#if !isEditing}
        <div class="flex flex-wrap gap-2 mb-8 bg-slate-950 p-2 rounded-xl border border-slate-800">
            {#each CATEGORIES as cat}
                <button
                    onclick={() => activeCategory = cat}
                    class="flex-1 min-w-[140px] py-2 px-3 rounded-lg text-sm font-bold transition-all {activeCategory === cat ? 'bg-slate-800 text-teal-300 border border-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900'}">
                    {cat}
                </button>
            {/each}
        </div>

        {#if isLoading}
            <p class="text-slate-500 text-center py-8">Loading documents...</p>
        {:else if knowledgeItems.length === 0}
            <div class="p-12 rounded-xl border border-slate-800 border-dashed text-center">
                <p class="text-slate-500 mb-4">No documents found for {activeCategory}.</p>
                <button onclick={() => openEditor()} class="text-teal-400 hover:text-teal-300 font-semibold text-sm underline">Create the first one</button>
            </div>
        {:else}
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                {#each knowledgeItems as item}
                    <div class="bg-slate-950 p-6 rounded-xl border border-slate-700 shadow-sm flex flex-col">
                        <div class="flex justify-between items-start mb-4">
                            <h3 class="text-lg font-bold text-slate-200">{item.title}</h3>
                            <span class="text-xs text-slate-500">{new Date(item.updated_at || item.created_at).toLocaleDateString()}</span>
                        </div>
                        <p class="text-slate-400 text-sm line-clamp-3 mb-6 flex-grow whitespace-pre-line">{item.content}</p>
                       
                        <div class="flex justify-end gap-3 border-t border-slate-800 pt-4">
                            <button onclick={() => deleteKnowledge(item.id)} class="text-slate-500 hover:text-red-400 text-sm font-semibold transition-colors">Delete</button>
                            <button onclick={() => openEditor(item)} class="text-teal-500 hover:text-teal-400 text-sm font-bold transition-colors">Edit Document</button>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}

    {:else}
        <div class="bg-slate-950 p-6 rounded-xl border border-slate-800 animate-in slide-in-from-bottom-4">
            <div class="flex justify-between items-center mb-6">
                <h3 class="text-xl font-bold text-teal-400">{currentItem.id ? 'Edit' : 'New'} Document</h3>
                <button onclick={closeEditor} class="text-slate-500 hover:text-slate-300 font-bold text-sm">✕ Cancel</button>
            </div>

            <label class="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Category *</label>
            <select bind:value={currentItem.category} onchange={handleCategoryDropdownChange} class="w-full bg-slate-900 text-white rounded-lg border-slate-700 focus:border-teal-400 focus:ring-teal-400 py-3 px-4 mb-6 cursor-pointer">
                <option value="" disabled>Select a category...</option>
                {#each CATEGORIES as cat}
                    <option value={cat}>{cat}</option>
                {/each}
            </select>

            <label class="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Document Title *</label>
            <input type="text" bind:value={currentItem.title} placeholder="e.g., Q3 Competitor Pricing Landscape" class="w-full bg-slate-900 text-white rounded-lg border-slate-700 focus:border-teal-400 focus:ring-teal-400 py-3 px-4 mb-6" />

            <div class="bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl mb-6">
                <h4 class="text-xs font-bold text-blue-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                    💡 Pro-Tips for AI Generation
                </h4>
                <ul class="text-sm text-slate-300 list-disc pl-5 space-y-1">
                    <li><strong>Chunks start at ##:</strong> Each section under a <code class="bg-slate-900 px-1 rounded text-teal-300">##</code> must be self-contained so the AI understands it out of context.</li>
                    <li><strong>Avoid Pronouns:</strong> Use "The user" or "The competitor" instead of "They" or "It".</li>
                    <li><strong>The "So What?":</strong> Include actionable takeaways (like frictions or learnings) to help the AI generate better ideas.</li>
                </ul>
            </div>

            <label class="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Markdown Content *</label>
            <textarea bind:value={currentItem.content} rows="16" placeholder="# Heading 1&#10;Add your notes here." class="w-full bg-slate-900 text-slate-200 rounded-lg border-slate-700 focus:border-teal-400 focus:ring-teal-400 py-3 px-4 mb-6 font-mono text-sm leading-relaxed"></textarea>

            <div class="flex justify-end gap-3">
                <button onclick={closeEditor} class="bg-transparent text-slate-400 hover:text-slate-200 font-bold py-3 px-6 rounded-lg transition-colors">Cancel</button>
                <button onclick={saveKnowledge} class="bg-teal-600 hover:bg-teal-500 text-white font-bold py-3 px-8 rounded-lg shadow-sm transition-colors">Save Document</button>
            </div>
        </div>
    {/if}
</div>