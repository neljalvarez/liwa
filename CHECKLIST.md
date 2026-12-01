# Development checklist

- [x] **Phase 1 · Foundation**: MV3 manifest, TypeScript + esbuild build, `activeTab` + on-demand injection, commands, storage-backed settings, modular structure
- [x] **Phase 2 · Text analysis**: Alt+X highlighted text (page, frames, inputs), Alt+Q visible text (capped at 6,000 chars), system prompt, JSON schema, response validation
- [x] **Phase 3 · Region capture + vision**: Alt+C crosshair overlay with no dimming, thin border, Esc/right-click cancel; crop handles DPR, zoom, scroll and the capture rate limit; selection border removed before capture; nothing stored
- [x] **Phase 4 · Result interface**: plain corner text in a closed Shadow DOM, transparent, no animation; auto contrast; "Analyzing…" status; concise errors; Esc dismiss; explanation toggle
- [x] **Phase 5 · Settings**: provider/model/key/test/load models, four modes, size, position, theme, display time, timeout, approved sites, shortcuts, history; toolbar popup
- [x] **Phase 6 · Security & privacy**: no host access to pages, no background capture, page text fenced as untrusted, key local-only, history off by default, restricted pages respected, no auto-clicking
- [x] **Phase 7 · Testing & polish**: 19 unit tests + 14 end-to-end browser checks passing; fixed Alt+E browser conflict (now Alt+Shift+E), hidden-row CSS bug and capture-quota failure found in testing

## Ideas for later
- Optional proxy (e.g. Vercel function) template for shared keys
- Answer history viewer with search
- Per-site default mode
