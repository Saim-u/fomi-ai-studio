'use client';

import { useState, useEffect, useCallback } from 'react';
import { mockPrompts } from '../lib/mockData';
import { APP_CONFIG, AI_MODELS, STYLE_PRESETS, ASPECT_RATIOS } from '../lib/constants';

/**
 * useGeneration hook
 * Owns workspace state and talks to the API routes:
 * - GET  /api/history   load saved nodes + credits
 * - POST /api/generate  create images (roots or branches)
 * - PATCH /api/items    favorite / upscale a node
 * - DELETE /api/items   clear the canvas
 *
 * The server is the source of truth for items and credits. The hook only
 * mirrors the latest server response in React state.
 */
export function useGeneration() {
  const [prompt, setPrompt] = useState(mockPrompts[0] || '');
  const [activeCanvasPrompt, setActiveCanvasPrompt] = useState('');
  const [count, setCount] = useState(4);
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [model, setModel] = useState(AI_MODELS[0].id);
  const [style, setStyle] = useState('photorealistic');
  const [seed, setSeed] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [credits, setCredits] = useState(APP_CONFIG.defaultCredits);

  // Saved canvas nodes (newest first). Used by canvas, grid and history strip.
  const [results, setResults] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [error, setError] = useState(null);

  // Signature Iteration Tree states
  const [branchParent, setBranchParent] = useState(null);
  const [selectedCompareIds, setSelectedCompareIds] = useState([]);

  // Load saved nodes + credits on mount
  useEffect(() => {
    let mounted = true;

    async function loadWorkspace() {
      try {
        const res = await fetch('/api/history', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || `Could not load workspace (HTTP ${res.status})`);
        }
        if (!mounted) return;
        setResults(Array.isArray(data?.items) ? data.items : []);
        if (typeof data?.credits === 'number') setCredits(data.credits);
      } catch (err) {
        if (mounted) setError(err.message || 'Could not load workspace');
      } finally {
        if (mounted) setIsLoadingHistory(false);
      }
    }

    loadWorkspace();
    return () => {
      mounted = false;
    };
  }, []);

  // Pick random inspiration prompt
  const setRandomPrompt = useCallback(() => {
    const randomIndex = Math.floor(Math.random() * mockPrompts.length);
    setPrompt(mockPrompts[randomIndex]);
  }, []);

  // Set branch parent from an existing node and inherit its settings
  const branchFromNode = useCallback((node, toastCallback) => {
    setBranchParent(node);
    setPrompt(node.prompt || '');
    if (node.aspectRatio && ASPECT_RATIOS.some((r) => r.id === node.aspectRatio)) {
      setAspectRatio(node.aspectRatio);
    }
    if (node.style && STYLE_PRESETS.some((s) => s.id === node.style)) {
      setStyle(node.style);
    }
    if (node.modelId && AI_MODELS.some((m) => m.id === node.modelId)) {
      setModel(node.modelId);
    }
    setNegativePrompt(node.negativePrompt || '');
    toastCallback?.(
      `Branching from node #${node.id.slice(-4)}. Settings are inherited from the parent.`,
      'info'
    );
  }, []);

  // Cancel branch
  const cancelBranch = useCallback(() => {
    setBranchParent(null);
  }, []);

  // Toggle node for A/B comparison (up to 2 nodes)
  const toggleCompareNode = useCallback((id, toastCallback) => {
    setSelectedCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 2) {
        toastCallback?.('You can compare 2 nodes at a time (replaced first selection)', 'info');
        return [prev[1], id];
      }
      return [...prev, id];
    });
  }, []);

  const clearCompare = useCallback(() => {
    setSelectedCompareIds([]);
  }, []);

  // Generate a root batch, or a single child node when branching
  const generate = useCallback(
    async (toastCallback) => {
      const trimmedPrompt = prompt.trim();
      if (!trimmedPrompt || isGenerating) return;

      const batchCount = branchParent ? 1 : count;
      if (credits < batchCount) {
        toastCallback?.(`Not enough credits. Need ${batchCount}, have ${credits}.`, 'error');
        return;
      }

      setIsGenerating(true);
      setError(null);
      setActiveCanvasPrompt(trimmedPrompt);

      try {
        const payload = {
          prompt: trimmedPrompt,
          count: batchCount,
          aspectRatio,
          model,
          style,
          seed: seed === '' || seed === null ? undefined : seed,
          negativePrompt: negativePrompt.trim() || undefined,
          parentId: branchParent ? branchParent.id : null,
        };

        const res = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || `Generation failed (HTTP ${res.status})`);
        }

        const newImages = Array.isArray(data?.images) ? data.images : [];
        if (typeof data?.credits === 'number') {
          setCredits(data.credits);
        }

        setResults((prev) => [...newImages, ...prev]);

        toastCallback?.(
          branchParent
            ? `Branched a new node from parent #${branchParent.id.slice(-4)}.`
            : `Generated ${newImages.length} image${newImages.length === 1 ? '' : 's'}.`,
          'success'
        );
        if (data?.notice) {
          toastCallback?.(data.notice, 'info');
        }

        setBranchParent(null);
      } catch (err) {
        console.error('Generation error:', err);
        setError(err.message || 'Error occurred while generating');
        toastCallback?.(err.message || 'Generation failed. Please try again.', 'error');
      } finally {
        setIsGenerating(false);
      }
    },
    [
      prompt,
      count,
      aspectRatio,
      model,
      style,
      seed,
      negativePrompt,
      credits,
      isGenerating,
      branchParent,
    ]
  );

  // Upscale: the server re-renders the image at a larger size
  const upscale = useCallback(async (item, toastCallback) => {
    if (!item || !item.id) return;
    if (item.isUpscaled) {
      toastCallback?.('This image is already upscaled.', 'info');
      return;
    }

    toastCallback?.('Upscaling image to a larger size...', 'info');

    try {
      const res = await fetch('/api/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, action: 'upscale' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Upscale failed (HTTP ${res.status})`);
      }

      if (data?.item) {
        setResults((prev) => prev.map((r) => (r.id === data.item.id ? data.item : r)));
      }

      const label = data?.notice || `Upscaled to ${data?.item?.width}×${data?.item?.height}.`;
      toastCallback?.(label, 'success');
    } catch (err) {
      console.error('Upscale error:', err);
      toastCallback?.(err.message || 'Upscale failed.', 'error');
    }
  }, []);

  // Toggle favorite on the server, then mirror the saved item
  const toggleFavorite = useCallback(async (id, toastCallback) => {
    try {
      const res = await fetch('/api/items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'favorite' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Could not update favorite (HTTP ${res.status})`);
      }

      if (data?.item) {
        setResults((prev) => prev.map((r) => (r.id === data.item.id ? data.item : r)));
      }
      toastCallback?.(data?.item?.isFavorite ? 'Added to favorites' : 'Removed from favorites', 'info');
    } catch (err) {
      console.error('Favorite error:', err);
      toastCallback?.(err.message || 'Could not update favorite.', 'error');
    }
  }, []);

  // Clear canvas: deletes all nodes and stored image files on the server
  const clearCanvas = useCallback(async (toastCallback) => {
    try {
      const res = await fetch('/api/items', { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Could not clear canvas (HTTP ${res.status})`);
      }

      setResults([]);
      setSelectedCompareIds([]);
      setBranchParent(null);
      if (typeof data?.credits === 'number') setCredits(data.credits);
      toastCallback?.('Canvas cleared. Saved images were deleted.', 'info');
    } catch (err) {
      console.error('Clear canvas error:', err);
      toastCallback?.(err.message || 'Could not clear canvas.', 'error');
    }
  }, []);

  return {
    prompt,
    setPrompt,
    activeCanvasPrompt,
    count,
    setCount,
    aspectRatio,
    setAspectRatio,
    model,
    setModel,
    style,
    setStyle,
    seed,
    setSeed,
    negativePrompt,
    setNegativePrompt,
    credits,
    results,
    history: results,
    isGenerating,
    isLoadingHistory,
    error,
    branchParent,
    branchFromNode,
    cancelBranch,
    selectedCompareIds,
    toggleCompareNode,
    clearCompare,
    generate,
    upscale,
    toggleFavorite,
    clearCanvas,
    setRandomPrompt,
  };
}
