// ui.js - Görsel SVG Harita Motoru, 4 Aşamalı Arena Arayüzü, İstatistik Dashboard ve Konfeti Efekti

class UIController {
    constructor() {
        this.selectedDayNumber = 1;
        this.activeScenario = "Günlük Hayat";
        this.arenaIndex = 0;
        this.arenaSentences = [];
        this.activeVocabSubtab = "word"; // 'word' | 'phrasal' | 'connector' | 'mistakes' | 'all'
        this.vocabRenderLimit = 100;
        this._lastCloudPullAt = 0;
        this._activeQuizKeyHandler = null;
        this._quizAutoAdvanceTimer = null;
        this.ttsMuted = false;
        try {
            this.ttsMuted = localStorage.getItem("LQ_TTS_MUTED") === "1";
        } catch (_) { }
        this._preferredEnVoice = null;
    }

    pickBestEnglishVoice() {
        if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
        const voices = window.speechSynthesis.getVoices() || [];
        if (voices.length === 0) return null;

        const enVoices = voices.filter(v => /^en[-_]/i.test(v.lang || ""));
        if (enVoices.length === 0) return null;

        const scoreVoice = (v) => {
            const name = (v.name || "").toLowerCase();
            const lang = (v.lang || "").toLowerCase();
            let s = 0;
            if (lang === "en-us") s += 20;
            else if (lang === "en-gb") s += 16;
            if (name.includes("natural") || name.includes("neural") || name.includes("online")) s += 50;
            if (name.includes("aria") || name.includes("jenny") || name.includes("guy")) s += 35;
            if (name.includes("google us english") || name.includes("google uk english")) s += 30;
            if (name.includes("ava") || name.includes("samantha") || name.includes("siri") || name.includes("allison") || name.includes("daniel")) s += 28;
            if (name.includes("enhanced") || name.includes("premium")) s += 22;
            if (v.localService === false) s += 5;
            return s;
        };

        const sorted = [...enVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
        this._preferredEnVoice = sorted[0];
        return this._preferredEnVoice;
    }

    speakEnglish(text, { force = false, delayMs = 150, rate = 0.88 } = {}) {
        const clean = (text || "").toString().trim();
        if (!clean) return;
        if (this.ttsMuted && !force) return;

        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

        const speakViaWebSpeech = () => {
            if (this.ttsMuted && !force) return;
            if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
            try {
                if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                    window.speechSynthesis.cancel();
                }
                if (window.speechSynthesis.paused) {
                    window.speechSynthesis.resume();
                }
                const utter = new SpeechSynthesisUtterance(clean);
                // iOS WebKit'te utter.voice atamak (özellikle yüklü olmayan Siri/Enhanced seslerde)
                // sessiz hataya yol açabildiği için iOS'ta sadece lang='en-US' bırakılır.
                if (isIOS) {
                    utter.lang = "en-US";
                } else {
                    const voice = this._preferredEnVoice || this.pickBestEnglishVoice();
                    if (voice) {
                        utter.voice = voice;
                        utter.lang = voice.lang || "en-US";
                    } else {
                        utter.lang = "en-US";
                    }
                }
                utter.rate = rate;
                utter.pitch = 1.0;
                utter.volume = 1.0;
                window.speechSynthesis.speak(utter);
            } catch (_) { }
        };

        const playIOSAudioWithFallback = async () => {
            const singleWord = /^[a-zA-Z-]+$/.test(clean) ? clean.toLowerCase() : null;
            if (!this._audioCache) this._audioCache = new Map();
            if (!this._audioPlayer) this._audioPlayer = new Audio();
            this._audioPlayer.setAttribute("playsinline", "");

            const playMp3 = (url) => {
                if (!url) return false;
                try {
                    this._audioPlayer.pause();
                    this._audioPlayer.src = url;
                    this._audioPlayer.playbackRate = rate < 0.75 ? 0.75 : 1.0;
                    const p = this._audioPlayer.play();
                    if (p && typeof p.catch === "function") {
                        p.catch(() => speakViaWebSpeech());
                    }
                    return true;
                } catch (_) {
                    return false;
                }
            };

            if (singleWord) {
                if (this._audioCache.has(singleWord)) {
                    const cachedUrl = this._audioCache.get(singleWord);
                    if (cachedUrl && playMp3(cachedUrl)) return;
                } else {
                    try {
                        const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(singleWord)}`);
                        if (res.ok) {
                            const data = await res.json();
                            let foundUrl = null;
                            if (Array.isArray(data)) {
                                for (const entry of data) {
                                    const ph = (entry.phonetics || []).find(p => p.audio && p.audio.trim());
                                    if (ph?.audio) {
                                        foundUrl = ph.audio.startsWith("//") ? "https:" + ph.audio : ph.audio;
                                        break;
                                    }
                                }
                            }
                            this._audioCache.set(singleWord, foundUrl);
                            if (foundUrl && playMp3(foundUrl)) return;
                        } else {
                            this._audioCache.set(singleWord, null);
                        }
                    } catch (_) { }
                }
            }

            speakViaWebSpeech();
        };

        try {
            if (this._ttsTimer) {
                clearTimeout(this._ttsTimer);
                this._ttsTimer = null;
            }
            if (isIOS) {
                playIOSAudioWithFallback();
                return;
            }
            if (force) {
                speakViaWebSpeech();
                return;
            }
            if (window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
                window.speechSynthesis.cancel();
            }
            const wait = Math.max(80, delayMs);
            this._ttsTimer = setTimeout(() => {
                this._ttsTimer = null;
                speakViaWebSpeech();
            }, wait);
        } catch (_) { }
    }

    setupMobileTTSUnlock() {
        if (typeof window === "undefined") return;
        if (this._ttsUnlocked) return;
        const unlock = () => {
            if (this._ttsUnlocked) return;
            this._ttsUnlocked = true;
            try {
                // iOS Safari & Chrome'da HTML5 <audio> oynatıcısını ilk dokunuşta aç (44 byte sessiz WAV)
                if (!this._audioPlayer) this._audioPlayer = new Audio();
                this._audioPlayer.setAttribute("playsinline", "");
                this._audioPlayer.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
                const p = this._audioPlayer.play();
                if (p && typeof p.catch === "function") p.catch(() => { });
            } catch (_) { }
        };
        document.addEventListener("touchstart", unlock, { once: true, passive: true });
        document.addEventListener("click", unlock, { once: true, passive: true });
    }

    stopActiveRecognition() {
        if (this._activeRecognition) {
            try {
                this._activeRecognition.onresult = null;
                this._activeRecognition.onerror = null;
                this._activeRecognition.onend = null;
                this._activeRecognition.abort();
            } catch (_) { }
            this._activeRecognition = null;
        }
    }

    updateTtsToggleUI() {
        const btn = document.getElementById("btn-tts-toggle");
        if (!btn) return;
        btn.textContent = this.ttsMuted ? "🔇" : "🔊";
        btn.title = this.ttsMuted
            ? "İngilizce Telaffuz Sessizde (Açmak için tıklayın)"
            : "İngilizce Telaffuz Açık (Kısmak için tıklayın)";
    }

    clearActiveQuizListeners() {
        this.stopActiveRecognition();
        if (this._ttsTimer) {
            clearTimeout(this._ttsTimer);
            this._ttsTimer = null;
        }
        try {
            if ("speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
                window.speechSynthesis.cancel();
            }
            if (this._audioPlayer) this._audioPlayer.pause();
        } catch (_) { }
        const storyPop = document.getElementById("story-translate-popup");
        if (storyPop) storyPop.style.display = "none";
        if (this._activeQuizKeyHandler) {
            document.removeEventListener("keydown", this._activeQuizKeyHandler);
            this._activeQuizKeyHandler = null;
        }
        if (this._quizAutoAdvanceTimer) {
            clearTimeout(this._quizAutoAdvanceTimer);
            this._quizAutoAdvanceTimer = null;
        }
    }

    setMobileFocusMode(enabled) {
        document.body.classList.toggle("mobile-focus-mode", Boolean(enabled));
    }

    async init() {
        const overview = await window.gameEngine.init();
        this.selectedDayNumber = overview.currentDayNumber;

        // Sürüm versiyonu rozetlerini cloudConfig.js'den güncelle
        const appVer = window.dbManager.getAppVersion();
        const navVer = document.getElementById("app-version-badge");
        const setVer = document.getElementById("settings-version-badge");
        if (navVer) navVer.textContent = appVer;
        if (setVer) setVer.textContent = appVer;

        // Tema ayarı
        const theme = overview.profile?.theme || "dark";
        document.documentElement.setAttribute("data-theme", theme);
        document.getElementById("btn-theme-toggle").textContent = theme === "dark" ? "🌙" : "☀️";

        // Doğal İngilizce Neural Ses (Web Speech API) hazırlığı
        this.updateTtsToggleUI();
        this.setupMobileTTSUnlock();
        if ("speechSynthesis" in window) {
            this.pickBestEnglishVoice();
            window.speechSynthesis.onvoiceschanged = () => this.pickBestEnglishVoice();
        }

        // Bulut durum dinleyicisi
        window.dbManager.onCloudStatusChange = (state, detail) => {
            this.updateCloudStatusBadge(state, detail);
        };

        this.bindGlobalEvents();
        await this.refreshAllViews();

        // Otomatik bulut çekme: sadece GitHub Gist üzerinden senkronize olur
        const autoPullIfConfigured = async (isInitial = false) => {
            try {
                const cfg = await window.dbManager.getCloudConfig();
                if (!cfg.githubToken || !cfg.username) return;
                this._lastCloudPullAt = Date.now();
                const pullRes = await window.dbManager.pullFromGitHubGist({ silent: true, merge: !isInitial });
                if (pullRes?.applied) {
                    const updatedOverview = await window.gameEngine.init();
                    this.selectedDayNumber = updatedOverview.currentDayNumber;
                    await this.refreshAllViews();
                    if (!isInitial && (pullRes.restoredWords > 0 || pullRes.restoredDays > 0)) {
                        this.showToast(`☁️ "${cfg.displayName || cfg.username}" buluttan güncellendi!`);
                    }
                }
            } catch (_) { }
        };

        const cloudCfg = await window.dbManager.getCloudConfig();
        if (!cloudCfg.username) {
            await this.openUsernamePromptModal(true);
        } else {
            await autoPullIfConfigured(true);
            await this.checkFirstRunApiPrompt();
        }

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && Date.now() - this._lastCloudPullAt > 20000) {
                autoPullIfConfigured(false);
            }
        });
    }

    bindGlobalEvents() {
        // Sekme Geçişleri
        document.querySelectorAll(".tab-btn").forEach(btn => {
            btn.addEventListener("click", async () => {
                this.clearActiveQuizListeners();
                this.setMobileFocusMode(false);
                document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
                document.querySelectorAll(".view-section").forEach(s => s.classList.remove("active"));
                btn.classList.add("active");
                const targetId = btn.getAttribute("data-tab");
                document.getElementById(targetId).classList.add("active");

                if (targetId === "vocab-view") {
                    await this.applySavedVocabLibraryPrefs();
                    await this.renderVocabLibrary();
                }
                if (targetId === "stats-view") await this.renderStatsDashboard();
                if (targetId === "settings-view") await this.loadSettingsForm();
                if (targetId === "map-view") await this.renderMapAndQuest();
                if (targetId === "sentence-practice-view") await this.renderSentencePracticeSetup();
                if (targetId === "vocab-test-view") await this.renderVocabTestSetup();
                if (targetId === "pronunciation-view") await this.renderPronunciationSetup();
                if (targetId === "listening-practice-view") await this.renderListeningPracticeSetup();
                if (targetId === "grammar-guide-view") await this.renderGrammarGuide();
                if (targetId === "paragraph-practice-view") await this.renderParagraphPracticeSetup();
                if (targetId === "story-reader-view") await this.renderStoryReaderSetup();
            });
        });

        // İngilizce Sesli Telaffuz Aç/Kapat (Varsayılan: Hep Açık, Basınca Kısar)
        document.getElementById("btn-tts-toggle")?.addEventListener("click", () => {
            this.ttsMuted = !this.ttsMuted;
            try {
                localStorage.setItem("LQ_TTS_MUTED", this.ttsMuted ? "1" : "0");
            } catch (_) { }
            if (this.ttsMuted && "speechSynthesis" in window) {
                window.speechSynthesis.cancel();
            }
            this.updateTtsToggleUI();
            this.showToast(this.ttsMuted ? "🔇 İngilizce sesli telaffuz kısıldı." : "🔊 İngilizce otomatik telaffuz açıldı!");
        });

        // Karanlık / Aydınlık Mod
        document.getElementById("btn-theme-toggle").addEventListener("click", async () => {
            const current = document.documentElement.getAttribute("data-theme") || "dark";
            const next = current === "dark" ? "light" : "dark";
            document.documentElement.setAttribute("data-theme", next);
            document.getElementById("btn-theme-toggle").textContent = next === "dark" ? "🌙" : "☀️";

            const profile = await window.dbManager.get("settings", "profile");
            if (profile) {
                profile.theme = next;
                profile.prefsUpdatedAt = new Date().toISOString();
                await window.dbManager.put("settings", profile);
                window.dbManager.scheduleCloudSync();
            }
        });

        // Hızlı Kelime / Phrasal Verb / Bağlaç Ekleme Butonları
        document.getElementById("btn-quick-add-word").addEventListener("click", () => this.openAddWordModal("word"));
        document.getElementById("btn-open-add-word-modal").addEventListener("click", () => this.openAddWordModal("word"));
        const btnAddPhrasal = document.getElementById("btn-open-add-phrasal-modal");
        if (btnAddPhrasal) btnAddPhrasal.addEventListener("click", () => this.openAddWordModal("phrasal"));
        const btnAddConnector = document.getElementById("btn-open-add-connector-modal");
        if (btnAddConnector) btnAddConnector.addEventListener("click", () => this.openAddWordModal("connector"));

        document.querySelectorAll("#add-type-preset-pills .scenario-pill").forEach(pill => {
            pill.addEventListener("click", () => {
                this.applyAddModalPreset(pill.getAttribute("data-preset"));
            });
        });

        // Toplu Eksik Yan Anlamları AI ile Tamamla (3-4 Anlam)
        const btnBulkEnrich = document.getElementById("btn-bulk-ai-enrich");
        if (btnBulkEnrich) {
            btnBulkEnrich.addEventListener("click", () => this.handleBulkAIEnrichMeanings());
        }

        // Üst Çubuktan İngilizce Seviyesi (CEFR) Değiştirme
        const hudCefr = document.getElementById("hud-cefr-select");
        if (hudCefr) {
            hudCefr.addEventListener("change", async (e) => {
                const newLvl = e.target.value;
                await window.gameEngine.updateTargetCefrLevel(newLvl);
                this.showToast(`🎓 İngilizce seviyeniz ${newLvl} olarak güncellendi! Günlük kelimeler ve cümleler ${newLvl} seviyesine göre uyarlandı.`);
                await this.refreshAllViews();
            });
        }

        document.getElementById("btn-close-add-word-modal").addEventListener("click", () => {
            document.getElementById("add-word-modal-overlay").style.display = "none";
        });

        // Aşama Modal Kapatma
        document.getElementById("btn-close-stage-modal").addEventListener("click", () => {
            this.clearActiveQuizListeners();
            this.setMobileFocusMode(false);
            document.getElementById("stage-modal-overlay").style.display = "none";
        });

        // AI ile Kelime Doldur
        document.getElementById("btn-ai-autofill-word").addEventListener("click", () => this.handleAIAutofillWord());

        // Özel Kelimeyi Kaydet
        document.getElementById("btn-save-custom-word").addEventListener("click", () => this.handleSaveCustomWord());

        // Kelime Paketleri & AI Toplu Kelime İndirme Merkezi Modalı
        const btnOpenPackModal = document.getElementById("btn-open-word-pack-modal");
        if (btnOpenPackModal) {
            btnOpenPackModal.addEventListener("click", () => {
                document.getElementById("word-pack-modal-overlay").style.display = "flex";
            });
        }
        const btnClosePackModal = document.getElementById("btn-close-word-pack-modal");
        if (btnClosePackModal) {
            btnClosePackModal.addEventListener("click", () => {
                document.getElementById("word-pack-modal-overlay").style.display = "none";
            });
        }

        // Hazır Seviye Paketlerini Yükle
        document.querySelectorAll(".btn-load-pack-filter").forEach(btn => {
            btn.addEventListener("click", async () => {
                const lvl = btn.getAttribute("data-lvl") || "ALL";
                const cat = btn.getAttribute("data-cat") || "ALL";
                const count = await window.dbManager.loadExtendedOxfordPack(lvl, cat);
                this.showToast(count > 0
                    ? `📦 ${count} yeni kelime/kalıp (${lvl === "ALL" ? "Karışık" : lvl}) havuza eklendi!`
                    : "📦 Bu paketteki tüm kelimeler zaten havuzunuzda mevcut.");
                await this.renderVocabLibrary();
                await this.updateHUD();
            });
        });

        // AI ile 15 Yeni Kelime Üret & Havuza Ekle
        const btnGenAIPack = document.getElementById("btn-generate-ai-vocab-pack");
        if (btnGenAIPack) {
            btnGenAIPack.addEventListener("click", async () => {
                const lvl = document.getElementById("ai-pack-level").value;
                const catType = document.getElementById("ai-pack-type").value;
                const topic = document.getElementById("ai-pack-topic").value.trim() || "Günlük Hayat";
                btnGenAIPack.disabled = true;
                btnGenAIPack.textContent = "⏳ AI 15 Kelime Üretiyor...";
                try {
                    const existing = await window.dbManager.getAll("vocabulary");
                    const existingTerms = existing.map(x => x.term);
                    const items = await window.geminiService.generateBulkVocabularyPack(lvl, catType, topic, existingTerms, 15);
                    const added = await window.dbManager.importBulkVocabulary(items);
                    this.showToast(`✨ AI tarafından üretilen ${added} yeni ${lvl} kelimesi/kalıbı havuza eklendi!`);
                    await this.renderVocabLibrary();
                    await this.updateHUD();
                } catch (err) {
                    this.showToast("❌ " + err.message);
                } finally {
                    btnGenAIPack.disabled = false;
                    btnGenAIPack.textContent = "✨ AI ile 15 Kelime İndir";
                }
            });
        }

        // Doğrudan Üst Çubuktan "🤖 Olmayan Kelimeleri AI ile Bul & Ekle"
        const btnFindMissingAI = document.getElementById("btn-ai-find-missing-words");
        if (btnFindMissingAI) {
            btnFindMissingAI.addEventListener("click", () => this.handleFindMissingWordsWithAI(btnFindMissingAI));
        }

        // Klasördeki oxford_3000.json Dosyasını Tek Tıkla Yükle (CORS olursa dosya seçiciyi otomatik açar)
        const btnLoadLocalOx3000 = document.getElementById("btn-load-local-oxford3000");
        if (btnLoadLocalOx3000) {
            btnLoadLocalOx3000.addEventListener("click", async () => {
                btnLoadLocalOx3000.disabled = true;
                btnLoadLocalOx3000.textContent = "⏳ Yükleniyor...";
                try {
                    const res = await fetch("./oxford_3000.json");
                    if (!res.ok) throw new Error("Yerel dosya doğrudan okunamadı");
                    const parsed = await res.json();
                    const added = await window.dbManager.importBulkVocabulary(parsed);
                    document.getElementById("word-pack-modal-overlay").style.display = "none";
                    this.showToast(`📚 oxford_3000.json başarıyla yüklendi: ${added} yeni kelime havuza eklendi!`);
                    await this.renderVocabLibrary();
                    await this.updateHUD();
                } catch (err) {
                    // file:// protokolünde tarayıcı güvenlik kısıtı varsa dosya seçiciyi doğrudan aç
                    this.showToast("📂 Lütfen açılan pencereden oxford_3000.json dosyasını seçin.");
                    document.getElementById("word-pack-modal-overlay").style.display = "none";
                    document.getElementById("input-bulk-vocab").click();
                } finally {
                    btnLoadLocalOx3000.disabled = false;
                    btnLoadLocalOx3000.textContent = "📚 oxford_3000.json (3.845 Kelime) İçe Aktar";
                }
            });
        }

        // Örnek CSV Şablonunu İndir
        const btnSampleCsv = document.getElementById("btn-download-sample-csv");
        if (btnSampleCsv) {
            btnSampleCsv.addEventListener("click", () => {
                const sampleCsv = [
                    "term,pos,cefr,tr,example",
                    "apple,noun,A1,elma,I eat an apple every morning.",
                    "happy,adjective,A1,mutlu,She is very happy today.",
                    "wake up,phrasal verb,A1,uyanmak,I wake up at seven.",
                    "because,connector,A1,çünkü,I stay home because it is raining.",
                    "decide,verb,A2,karar vermek,We decided to learn English."
                ].join("\n");
                const blob = new Blob([sampleCsv], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "ornek_kelime_sablonu.csv";
                a.click();
                URL.revokeObjectURL(url);
                this.showToast("⬇️ Örnek CSV şablonu indirildi!");
            });
        }

        // Dışarıdan Toplu JSON / CSV Yükle (Oxford 3000 / NGSL Formatı)
        document.getElementById("input-bulk-vocab").addEventListener("change", (e) => this.handleBulkVocabUpload(e));

        // Kelime Arama, Sıralama & Alt Sekme Filtreleme (Tercihler profile kaydedilir)
        const persistVocabLibraryPrefs = () => {
            window.dbManager.saveProfilePrefs({
                vocabLibraryPrefs: {
                    subtab: this.activeVocabSubtab,
                    filterStatus: document.getElementById("vocab-filter-status")?.value || "all",
                    filterCefr: document.getElementById("vocab-filter-cefr")?.value || "all",
                    sortOrder: document.getElementById("vocab-sort-order")?.value || "default"
                }
            }).catch(() => { });
        };

        ["vocab-search", "vocab-filter-status", "vocab-filter-cefr", "vocab-sort-order"].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("input", () => {
                    this.vocabRenderLimit = 100;
                    if (id !== "vocab-search") persistVocabLibraryPrefs();
                    this.renderVocabLibrary();
                });
                el.addEventListener("change", () => {
                    this.vocabRenderLimit = 100;
                    if (id !== "vocab-search") persistVocabLibraryPrefs();
                    this.renderVocabLibrary();
                });
            }
        });

        document.querySelectorAll("#vocab-subtabs .vocab-subtab-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                document.querySelectorAll("#vocab-subtabs .vocab-subtab-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                this.activeVocabSubtab = btn.getAttribute("data-subtab");
                this.vocabRenderLimit = 100;
                if (this.activeVocabSubtab === "mistakes") {
                    const sortEl = document.getElementById("vocab-sort-order");
                    if (sortEl) sortEl.value = "most_wrong";
                }
                persistVocabLibraryPrefs();
                this.renderVocabLibrary();
            });
        });

        // Günlük SRS Isınma Turu (varsa)
        document.getElementById("btn-warmup-srs")?.addEventListener("click", () => this.openSRSWarmupModal());

        // Hata Telafi Sınavı Başlat
        document.getElementById("btn-start-mistake-exam").addEventListener("click", () => this.openMistakeRecoveryExam());

        // Ayarlar & API Key Kaydetme
        document.getElementById("btn-toggle-key-vis").addEventListener("click", () => {
            const inp = document.getElementById("setting-api-key");
            inp.type = inp.type === "password" ? "text" : "password";
        });
        document.getElementById("btn-save-settings").addEventListener("click", () => this.saveSettingsForm());
        document.getElementById("btn-test-api").addEventListener("click", () => this.testGeminiConnection());
        document.getElementById("btn-open-prompt-editor")?.addEventListener("click", () => this.openPromptEditorModal());
        document.getElementById("btn-close-prompt-editor")?.addEventListener("click", () => {
            document.getElementById("prompt-editor-modal").style.display = "none";
        });
        document.getElementById("btn-reset-all-prompts")?.addEventListener("click", () => {
            const defs = window.geminiService.getDefaultPromptTemplates();
            ["arenaGenerate", "arenaAlternative", "arenaSimplify", "arenaEvaluate"].forEach(k => {
                const el = document.getElementById(`pe-${k}`);
                if (el) el.value = defs[k] || "";
            });
            this.showToast("🔄 Varsayılan promptlar yüklendi. Kalıcı olması için Kaydet'e basın.");
        });
        document.getElementById("btn-save-all-prompts")?.addEventListener("click", () => this.savePromptEditorModal());
        document.getElementById("btn-scan-models").addEventListener("click", () => {
            const keyVal = document.getElementById("setting-api-key").value.trim();
            this.scanAndPopulateModels(keyVal, "setting-ai-model", "model-scan-info");
        });

        // Üstteki AI Durum Rozetine tıklayınca da API Kurulum/Model Tarama penceresini aç
        document.getElementById("hud-ai-mode").style.cursor = "pointer";
        document.getElementById("hud-ai-mode").addEventListener("click", () => {
            this.openOnboardingModal();
        });

        // İlk Kurulum (Onboarding) Modal Eventleri
        document.getElementById("btn-close-onboarding").addEventListener("click", () => {
            document.getElementById("api-onboarding-modal").style.display = "none";
        });
        document.getElementById("btn-onboard-skip-demo").addEventListener("click", () => {
            document.getElementById("api-onboarding-modal").style.display = "none";
            this.showToast("🧪 Demo Modu aktif. İstediğiniz zaman sağ üstten veya Ayarlar'dan Gemini API Key girebilirsiniz.");
        });
        document.getElementById("btn-onboard-toggle-vis").addEventListener("click", () => {
            const inp = document.getElementById("onboard-api-key");
            inp.type = inp.type === "password" ? "text" : "password";
        });
        document.getElementById("btn-onboard-scan-models").addEventListener("click", () => {
            const keyVal = document.getElementById("onboard-api-key").value.trim();
            this.scanAndPopulateModels(keyVal, "onboard-ai-model", "onboard-scan-status");
        });
        document.getElementById("btn-onboard-save-start").addEventListener("click", async () => {
            const keyVal = document.getElementById("onboard-api-key").value.trim();
            const modelVal = document.getElementById("onboard-ai-model").value;
            if (!keyVal) {
                this.showToast("⚠️ Lütfen önce Google Gemini API Key girin veya Demo Modunu seçin.");
                return;
            }
            const aiConfig = await window.geminiService.getConfig();
            await window.dbManager.put("settings", {
                ...aiConfig,
                key: "aiConfig",
                apiKey: keyVal,
                model: modelVal,
                updatedAt: new Date().toISOString()
            });
            document.getElementById("api-onboarding-modal").style.display = "none";
            await this.updateHUD();
            await this.loadSettingsForm();
            window.dbManager.syncToGitHubGist({ silent: true }).catch(() => { });
            this.showToast(`✅ Gemini API Key ve "${modelVal}" modeli buluta kaydedildi!`);
        });

        // İlerleme Sıfırlama
        const btnResetKeepWords = document.getElementById("btn-reset-progress-keep-words");
        if (btnResetKeepWords) {
            btnResetKeepWords.addEventListener("click", () => this.handleResetProgressKeepWords());
        }

        // Üstteki Kullanıcı Rozeti tıklanınca Profil Seçim Modalını aç
        document.getElementById("hud-cloud-mode")?.addEventListener("click", () => this.openUsernamePromptModal(false));

        // Kullanıcı Seçim Modalı Kapatma (sadece aktif kullanıcı seçiliyse kapatılabilir)
        document.getElementById("btn-close-user-modal")?.addEventListener("click", async () => {
            const cfg = await window.dbManager.getCloudConfig();
            if (!cfg.username) {
                this.showToast("⚠️ Devam etmek için lütfen listeden adınızı seçin.");
                return;
            }
            document.getElementById("username-prompt-modal").style.display = "none";
        });
    }

    async refreshAllViews() {
        await this.updateHUD();
        await this.renderMapAndQuest();
    }

    async updateHUD() {
        const profile = await window.dbManager.get("settings", "profile");
        const dueSRS = await window.dbManager.getDueSRSWords();
        const isLive = await window.geminiService.isLiveMode();

        if (profile) {
            document.getElementById("hud-streak").textContent = profile.streak || 0;
            document.getElementById("hud-xp").textContent = `${profile.xp || 0} XP`;
            document.getElementById("hud-level").textContent = `Lv.${profile.level || 1}`;
            const hudCefr = document.getElementById("hud-cefr-select");
            if (hudCefr && profile.cefrLevel) {
                hudCefr.value = profile.cefrLevel;
            }
        }

        const badge = document.getElementById("srs-due-badge");
        const warmupCnt = document.getElementById("warmup-count");
        if (warmupCnt) warmupCnt.textContent = dueSRS.length;
        if (dueSRS.length > 0) {
            badge.style.display = "inline-block";
            badge.textContent = dueSRS.length;
        } else {
            badge.style.display = "none";
        }

        const aiPill = document.getElementById("hud-ai-mode");
        const dot = aiPill.querySelector(".status-dot");
        const txt = document.getElementById("hud-ai-text");
        if (isLive) {
            dot.className = "status-dot live";
            txt.textContent = "Gemini AI Aktif";
        } else {
            dot.className = "status-dot demo";
            txt.textContent = "Demo Modu";
        }

        await this.updateCloudStatusBadge();
    }

    async updateCloudStatusBadge(state = null, detail = null) {
        const pill = document.getElementById("hud-cloud-mode");
        const dot = document.getElementById("hud-cloud-dot");
        const txt = document.getElementById("hud-cloud-text");
        if (!pill || !dot || !txt) return;

        const cfg = await window.dbManager.getCloudConfig();
        const labelName = cfg.displayName || cfg.username;
        const userLabel = labelName ? `👤 ${labelName}` : "👤 Kullanıcı Seç";

        if (state === "syncing") {
            dot.className = "status-dot demo";
            txt.textContent = `${userLabel} • ⏳`;
            return;
        }
        if (state === "error") {
            dot.className = "status-dot demo";
            txt.textContent = `${userLabel} • ⚠️`;
            if (detail) pill.title = detail;
            return;
        }
        if (cfg.githubToken && cfg.username) {
            dot.className = "status-dot live";
            txt.textContent = `${userLabel} • ☁️`;
            pill.title = cfg.lastSyncAt
                ? `Kullanıcı: ${labelName} | Son Bulut Eşitleme: ${new Date(cfg.lastSyncAt).toLocaleString("tr-TR")}`
                : `Kullanıcı: ${labelName} | GitHub Gist Bulut Aktif`;
        } else if (!cfg.githubToken) {
            dot.className = "status-dot demo";
            txt.textContent = `${userLabel} • ⚠️ Config Yok`;
            pill.title = "cloudConfig.js içinde şifreli GitHub Token tanımlı değil.";
        } else {
            dot.className = "status-dot demo";
            txt.textContent = "👤 Kullanıcı Seç";
            pill.title = "Başlamak için kullanıcı seçin";
        }
    }

    // =========================================================================
    // 1. KIVRIMLI SVG İLERLEME HARİTASI VE 4 AŞAMALI GÜNLÜK GÖREV PANELİ
    // =========================================================================
    async renderMapAndQuest() {
        const container = document.getElementById("svg-map-container");
        if (!container) {
            const spView = document.getElementById("sentence-practice-view");
            const spCont = document.getElementById("sentence-practice-container");
            if (spView && spView.classList.contains("active") && spCont && !spCont.innerHTML.trim()) {
                await this.renderSentencePracticeSetup();
            }
            return;
        }
        const overview = await window.gameEngine.getMapOverview();
        const days = overview.days;
        const avatarEmoji = overview.profile?.avatar || "🧙‍♂️";

        // Kıvrımlı S-Eğrisi SVG Koordinatları Hesaplama
        const nodeSpacingY = 95;
        const svgHeight = Math.max(600, days.length * nodeSpacingY + 90);
        const svgWidth = 500;

        const coords = days.map((d, idx) => {
            const y = svgHeight - 65 - idx * nodeSpacingY;
            const wave = Math.sin(idx * 1.15) * 125;
            const x = Math.round(svgWidth / 2 + wave);
            return { x, y, day: d };
        });

        // Yumuşak Bezier Path Oluşturma
        let fullPathD = `M ${coords[0].x} ${coords[0].y}`;
        for (let i = 0; i < coords.length - 1; i++) {
            const curr = coords[i];
            const next = coords[i + 1];
            const midY = (curr.y + next.y) / 2;
            fullPathD += ` C ${curr.x} ${midY}, ${next.x} ${midY}, ${next.x} ${next.y}`;
        }

        // Aktif ilerleme yolu
        const unlockedIndex = Math.max(0, coords.findIndex(c => c.day.dayNumber === overview.currentDayNumber));
        let activePathD = `M ${coords[0].x} ${coords[0].y}`;
        for (let i = 0; i < unlockedIndex; i++) {
            const curr = coords[i];
            const next = coords[i + 1];
            const midY = (curr.y + next.y) / 2;
            activePathD += ` C ${curr.x} ${midY}, ${next.x} ${midY}, ${next.x} ${next.y}`;
        }

        const activeCoord = coords.find(c => c.day.dayNumber === this.selectedDayNumber) || coords[unlockedIndex] || coords[0];

        let nodesSvg = "";
        coords.forEach(({ x, y, day }) => {
            const isSelected = day.dayNumber === this.selectedDayNumber;
            const isCompleted = day.completed;
            const isUnlocked = day.unlocked;

            const fill = isCompleted ? "#10b981" : (isUnlocked ? "#6366f1" : "#334155");
            const stroke = isSelected ? "#fbbf24" : "#ffffff";
            const strokeW = isSelected ? 5 : 2.5;
            const icon = isCompleted ? "⭐" : (isUnlocked ? `GÜN ${day.dayNumber}` : "🔒");

            nodesSvg += `
                <g class="map-node-group" data-day="${day.dayNumber}" transform="translate(${x}, ${y})">
                    ${isSelected ? `<circle r="38" fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="5,5" />` : ""}
                    <circle r="29" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />
                    <text y="5" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">${icon}</text>
                    <rect x="-85" y="34" width="170" height="22" rx="6" fill="rgba(15,23,42,0.85)" />
                    <text y="49" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="600">
                        Gün ${day.dayNumber}: ${day.title.split(":")[0]}
                    </text>
                </g>
            `;
        });

        // Avatar Düğümü
        const avatarSvg = `
            <g class="avatar-walker" id="map-avatar-token" transform="translate(${activeCoord.x}, ${activeCoord.y - 44})">
                <circle r="22" fill="#0f172a" stroke="#10b981" stroke-width="3" />
                <text y="8" text-anchor="middle" font-size="22">${avatarEmoji}</text>
            </g>
        `;

        container.innerHTML = `
            <svg class="adventure-svg" viewBox="0 0 ${svgWidth} ${svgHeight}">
                <defs>
                    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                        <feGaussianBlur stdDeviation="4" result="blur" />
                        <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                </defs>
                <!-- Arka Plan Patika -->
                <path d="${fullPathD}" fill="none" stroke="var(--map-trail-bg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="14 10" />
                <!-- Tamamlanan Parlak Patika -->
                <path d="${activePathD}" fill="none" stroke="var(--map-trail-active)" stroke-width="8" stroke-linecap="round" filter="url(#glow)" />
                ${nodesSvg}
                ${avatarSvg}
            </svg>
        `;

        // Gün düğümlerine tıklama
        container.querySelectorAll(".map-node-group").forEach(node => {
            node.addEventListener("click", async () => {
                const clickedDay = parseInt(node.getAttribute("data-day"), 10);
                const targetObj = days.find(d => d.dayNumber === clickedDay);
                if (!targetObj || !targetObj.unlocked) {
                    this.showToast("🔒 Bu gün henüz kilitli! Önceki günün 4 aşamasını tamamlayın.");
                    return;
                }
                this.selectedDayNumber = clickedDay;
                await this.renderMapAndQuest();
            });
        });

        await this.renderDayQuestPanel(this.selectedDayNumber);
    }

    async renderDayQuestPanel(dayNumber) {
        const panel = document.getElementById("day-quest-panel");
        const { day, words, phrases } = await window.gameEngine.getDayFullDetails(dayNumber);

        const stageMeta = [
            {
                num: 1,
                icon: "🔍",
                name: "Aşama 1: Kelime Avı Testi (Karışık Havuz & Yan Anlamlar)",
                desc: "Öğrenilmeyi bekleyen kelimelerden doğrudan çift yönlü (EN↔TR) çoktan seçmeli test."
            },
            {
                num: 2,
                icon: "🧩",
                name: "Aşama 2: Bağlaç & Phrasal Verb Testi",
                desc: "Havuzdaki bağlaç ve phrasal verblerden doğrudan çift yönlü çoktan seçmeli test."
            },
            {
                num: 3,
                icon: "⚔️",
                name: "Aşama 3: Aktif Çeviri Arenası (10 Cümle)",
                desc: "Günün kelime ve kalıplarını içeren 10 Türkçe -> İngilizce çeviri ve 3 katmanlı AI analizi."
            },
            {
                num: 4,
                icon: "🐉",
                name: "Aşama 4: Gün Sonu Hikayesi (Boss Battle)",
                desc: "Tüm hedef ifadelerin birleştiği İngilizce hikayeyi Türkçeye çevir ve günü tamamla!"
            }
        ];

        const stagesHtml = stageMeta.map(s => {
            const st = day.stageStatus[s.num] || { unlocked: false, completed: false };
            const stateClass = st.completed ? "completed" : (st.unlocked ? "unlocked" : "locked");
            const btnLabel = st.completed ? "Tekrar Oyna ✓" : (st.unlocked ? "Başlat ▶" : "🔒 Kilitli");
            const btnClass = st.completed ? "btn-secondary" : (st.unlocked ? "btn-primary" : "btn-secondary");

            return `
                <div class="stage-step-card ${stateClass}">
                    <div class="stage-step-left">
                        <div class="stage-icon-circle">${s.icon}</div>
                        <div>
                            <h4>${s.name}</h4>
                            <p class="text-muted">${s.desc}</p>
                        </div>
                    </div>
                    <button class="btn ${btnClass} btn-sm btn-launch-stage" data-stage="${s.num}" ${!st.unlocked ? "disabled" : ""}>
                        ${btnLabel}
                    </button>
                </div>
            `;
        }).join("");

        panel.innerHTML = `
            <div class="quest-day-banner">
                <span class="quest-day-tag">GÜN ${day.dayNumber} ${day.completed ? "• TAMAMLANDI 🏆" : "• AKTİF GÖREV"}</span>
                <h2>${day.title}</h2>
                <p class="text-muted">Her aşama bir sonrakinin kilidini açar. 4. Aşama (Boss Battle) bittiğinde yeni güne geçersin.</p>
            </div>
            <div class="stage-roadmap">
                ${stagesHtml}
            </div>
        `;

        panel.querySelectorAll(".btn-launch-stage").forEach(btn => {
            btn.addEventListener("click", () => {
                const stNum = parseInt(btn.getAttribute("data-stage"), 10);
                this.openStageModal(dayNumber, stNum);
            });
        });
    }

    // =========================================================================
    // 2. AŞAMA 1, 2, 3 ve 4 MODAL PENCERELERİ
    // =========================================================================
    async openStageModal(dayNumber, stageNum) {
        const overlay = document.getElementById("stage-modal-overlay");
        const badge = document.getElementById("stage-modal-badge");
        const title = document.getElementById("stage-modal-title");
        const body = document.getElementById("stage-modal-body");

        overlay.style.display = "flex";
        this.setMobileFocusMode(true);
        badge.textContent = `Gün ${dayNumber} • Aşama ${stageNum}`;

        const { day, words, phrases } = await window.gameEngine.getDayFullDetails(dayNumber);

        if (stageNum === 1 || stageNum === 2) {
            const isWords = stageNum === 1;
            title.textContent = isWords ? "🔍 Aşama 1: Kelime Avı Testi (Karışık Havuz)" : "🧩 Aşama 2: Bağlaç & Kalıp Testi (Karışık Havuz)";
            const items = isWords ? words : phrases;
            const currentDecisions = {};
            items.forEach(item => {
                currentDecisions[item.id] = "learn";
            });

            // 3 kart gösterme adımını kaldırıp doğrudan çoktan seçmeli teste geçiyoruz
            await this.renderMultipleChoiceQuiz(dayNumber, stageNum, items, currentDecisions);
        } else if (stageNum === 3) {
            await this.renderStage3Arena(dayNumber, words, phrases);
        } else if (stageNum === 4) {
            await this.renderStage4BossBattle(dayNumber, words, phrases);
        }
    }

    // Kelime veya Phrasal Verb İçin Aşamalı Harf İpucu Maskesi (İstenen sayıda harfi sırayla açar)
    buildWordMaskHint(term, revealCount = 1) {
        const cleanTerm = (term || "").trim();
        let remaining = Math.max(1, revealCount);
        const words = cleanTerm.split(/\s+/);

        const masked = words.map(w => {
            const chars = w.split("").map(ch => {
                if (!/[a-zA-Z0-9]/.test(ch)) return ch;
                if (remaining > 0) {
                    remaining--;
                    return ch;
                }
                return "_";
            });
            return chars.join(" ");
        }).join("   ");

        const letterCount = cleanTerm.replace(/[^a-zA-Z0-9]/g, "").length;
        const shownCount = Math.min(revealCount, letterCount);
        return `${masked}  (${shownCount}/${letterCount} harf${words.length > 1 ? `, ${words.length} kelime` : ""})`;
    }

    // Tekil Yan Anlam Odaklı ve Seçili Soru Tipine Göre (Şıklı + Yazmalı) Soru Üretici
    buildVocabQuizQuestion(item, idx, allVocab, targetCategory = "all", questionTypeMode = "mixed") {
        const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);
        const meaningsArr = Array.isArray(item.meanings) && item.meanings.length > 0
            ? item.meanings
            : [{ tr: item.term, context: "Genel", example: "" }];

        const chosenMeaningIndex = (typeof item.currentMeaningIndex === "number" ? item.currentMeaningIndex : idx) % meaningsArr.length;
        const targetMeaningObj = meaningsArr[chosenMeaningIndex];
        const singleTrMeaning = targetMeaningObj.tr;
        const meaningContext = targetMeaningObj.context || `${chosenMeaningIndex + 1}. Anlam`;

        const canWriteEn = item.status === "learning" || item.status === "review";
        let direction;
        if (questionTypeMode === "write_only") {
            direction = canWriteEn ? "WRITE_EN" : (Math.random() < 0.5 ? "EN_TO_TR" : "TR_TO_EN");
        } else if (questionTypeMode === "mc_only") {
            direction = Math.random() < 0.5 ? "EN_TO_TR" : "TR_TO_EN";
        } else {
            const roll = Math.random();
            direction = (canWriteEn && roll < 0.45) ? "WRITE_EN" : (roll < 0.725 ? "EN_TO_TR" : "TR_TO_EN");
        }

        if (direction === "WRITE_EN") {
            return {
                type: "WRITE_EN",
                badge: `🇹🇷 Türkçe ➔ ⌨️ İngilizcesini Yaz (${chosenMeaningIndex + 1}. Anlam • ${meaningContext})`,
                promptTitle: singleTrMeaning,
                promptSub: `Bağlam: ${meaningContext} • Tür: ${item.partOfSpeech} • Seviye: ${item.cefr || "B1"}`,
                correctAnswer: item.term,
                options: [],
                termObj: item,
                testedMeaningIndex: chosenMeaningIndex,
                testedMeaningObj: targetMeaningObj
            };
        }

        const sameCatPool = targetCategory !== "all"
            ? allVocab.filter(v => v.id !== item.id && v.category === targetCategory)
            : [];
        const distractorsPool = shuffle(sameCatPool);
        const fallbackDistractors = shuffle(allVocab.filter(v => v.id !== item.id));
        const finalDistractors = (distractorsPool.length >= 3 ? distractorsPool : fallbackDistractors).slice(0, 3);

        if (direction === "EN_TO_TR") {
            const wrongTrOptions = finalDistractors.map(v => {
                const mList = v.meanings || [];
                const pick = mList[Math.floor(Math.random() * mList.length)] || { tr: v.term };
                return pick.tr;
            });
            return {
                type: "EN_TO_TR",
                badge: `🇬🇧 İngilizce ➔ 🇹🇷 Türkçe (${chosenMeaningIndex + 1}. Anlam • ${meaningContext})`,
                promptTitle: item.term,
                promptSub: targetMeaningObj.example
                    ? `Örnek Bağlam: "${targetMeaningObj.example}"`
                    : `Bağlam: ${meaningContext} (${item.partOfSpeech})`,
                correctAnswer: singleTrMeaning,
                options: shuffle([singleTrMeaning, ...wrongTrOptions]),
                termObj: item,
                testedMeaningIndex: chosenMeaningIndex,
                testedMeaningObj: targetMeaningObj
            };
        }

        const wrongEnOptions = finalDistractors.map(v => v.term);
        return {
            type: "TR_TO_EN",
            badge: `🇹🇷 Türkçe ➔ 🇬🇧 İngilizce Seç (${chosenMeaningIndex + 1}. Anlam • ${meaningContext})`,
            promptTitle: singleTrMeaning,
            promptSub: `Bağlam: ${meaningContext} • Tür: ${item.partOfSpeech}`,
            correctAnswer: item.term,
            options: shuffle([item.term, ...wrongEnOptions]),
            termObj: item,
            testedMeaningIndex: chosenMeaningIndex,
            testedMeaningObj: targetMeaningObj
        };
    }

    // Ortak Kelime Soru Etkileşimi (Yazmalı Mod + Çoktan Seçmeli Mod)
    mountVocabQuestionBox(quizBoxEl, q, { onSuccess, onMistake, onAutoAdvance = null }) {
        this.clearActiveQuizListeners();

        let answered = false;
        let wrongTries = 0;
        let hintLvl = 0;
        let answerWasRevealed = false;
        let cooldownTimer = null;

        if (q.type === "WRITE_EN") {
            const totalLetters = (q.correctAnswer || "").replace(/[^a-zA-Z0-9]/g, "").length;
            quizBoxEl.innerHTML = `
                <small class="text-muted">Verilen Türkçe anlamın İngilizce karşılığını aşağıya <strong>yazın</strong>:</small>
                <h2 class="quiz-prompt-word">${q.promptTitle}</h2>
                <p class="text-muted quiz-prompt-sub">${q.promptSub}</p>

                <div class="form-group" style="margin-top:1rem;">
                    <div class="input-with-btn">
                        <input type="text" id="quiz-write-input" class="form-input" autocomplete="off" spellcheck="false"
                            placeholder="İngilizce kelimeyi veya kalıbı yazın (Enter ile kontrol et)..." />
                        <button type="button" class="btn btn-primary" id="btn-quiz-check-write">✅ Kontrol Et</button>
                    </div>
                    <div style="display:flex;gap:0.5rem;margin-top:0.5rem;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="hint-chip-btn" id="btn-quiz-write-hint">💡 Harf Al (+1 Harf)</button>
                        <button type="button" class="hint-chip-btn" id="btn-quiz-reveal-answer" style="display:none;color:var(--accent-warning);">👁️ Cevabı Göster</button>
                    </div>
                    <div id="quiz-write-hint-box" class="hint-reveal-box" style="display:none;"></div>
                </div>
                <div id="quiz-step-feedback" style="margin-top:1rem;"></div>
            `;

            const inputEl = document.getElementById("quiz-write-input");
            const checkBtn = document.getElementById("btn-quiz-check-write");
            const hintBtn = document.getElementById("btn-quiz-write-hint");
            const revealBtn = document.getElementById("btn-quiz-reveal-answer");
            const hintBox = document.getElementById("quiz-write-hint-box");
            const fbEl = document.getElementById("quiz-step-feedback");

            setTimeout(() => inputEl && inputEl.focus(), 40);

            // Her 7 saniyede bir sınırsız harf alma hakkı
            hintBtn.addEventListener("click", () => {
                if (answered || hintBtn.disabled) return;
                hintLvl++;
                hintBox.style.display = "block";
                hintBox.innerHTML = `💡 <strong>Harf İpucu:</strong> <code style="font-size:0.98rem;letter-spacing:1.2px;">${this.buildWordMaskHint(q.correctAnswer, hintLvl)}</code>`;
                inputEl.focus();

                if (hintLvl >= totalLetters) {
                    hintBtn.disabled = true;
                    hintBtn.textContent = "✅ Tüm Harfler Açıldı";
                    return;
                }

                let secsLeft = 7;
                hintBtn.disabled = true;
                hintBtn.textContent = `⏳ Yeni Harf Hakkı: ${secsLeft} sn`;
                if (cooldownTimer) clearInterval(cooldownTimer);
                cooldownTimer = setInterval(() => {
                    if (answered || !document.body.contains(hintBtn)) {
                        clearInterval(cooldownTimer);
                        return;
                    }
                    secsLeft--;
                    if (secsLeft <= 0) {
                        clearInterval(cooldownTimer);
                        hintBtn.disabled = false;
                        hintBtn.textContent = "💡 Harf Al (+1 Harf)";
                    } else {
                        hintBtn.textContent = `⏳ Yeni Harf Hakkı: ${secsLeft} sn`;
                    }
                }, 1000);
            });

            // Cevabı Göster: Cevabı gösterir AMA soru geçilmez, kullanıcının pekiştirmek için tekrar yazmasını bekler!
            revealBtn.addEventListener("click", () => {
                if (answered) return;
                answerWasRevealed = true;
                revealBtn.style.display = "none";
                inputEl.value = "";
                inputEl.focus();
                this.speakEnglish(q.correctAnswer);
                fbEl.innerHTML = `
                    <div class="feedback-banner" style="background:rgba(245,158,11,0.2);color:#fbbf24;">
                        👁️ <strong>Doğru Cevap:</strong> <code style="font-size:1rem;">${q.correctAnswer}</code> (${q.testedMeaningObj.tr})
                        ${q.testedMeaningObj.example ? `<br><small>Örnek: "${q.testedMeaningObj.example}"</small>` : ""}
                        <br><strong>✍️ Pekiştirmek için lütfen yukarıdaki kutuya <code>${q.correctAnswer}</code> yazıp Kontrol Et'e basın!</strong>
                    </div>`;
            });

            const checkTypedAnswer = async () => {
                if (answered) return;
                const val = inputEl.value.trim().toLowerCase().replace(/\s+/g, " ");
                const expected = q.correctAnswer.trim().toLowerCase().replace(/\s+/g, " ");
                if (!val) {
                    this.showToast("⚠️ Lütfen İngilizce karşılığını yazın.");
                    return;
                }

                if (val === expected) {
                    answered = true;
                    if (cooldownTimer) clearInterval(cooldownTimer);
                    inputEl.disabled = true;
                    inputEl.style.borderColor = "var(--accent-primary)";
                    checkBtn.disabled = true;
                    hintBtn.disabled = true;
                    revealBtn.style.display = "none";
                    this.speakEnglish(q.correctAnswer);
                    fbEl.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(16,185,129,0.18);color:#34d399;">
                            ✅ <strong>${answerWasRevealed ? "Harika, tekrar yazarak pekiştirdin!" : "Doğru Yazdın!"}</strong> <code>${q.correctAnswer}</code> = <strong>${q.testedMeaningObj.tr}</strong>
                            ${q.testedMeaningObj.example ? `<br><small style="opacity:0.9;">Örnek: "${q.testedMeaningObj.example}"</small>` : ""}
                        </div>`;
                    await onSuccess(wrongTries === 0 && !answerWasRevealed, answerWasRevealed);
                    if (typeof onAutoAdvance === "function") {
                        const advanceWait = this.ttsMuted ? 550 : 1050;
                        this._quizAutoAdvanceTimer = setTimeout(() => {
                            onAutoAdvance();
                        }, advanceWait);
                    }
                } else {
                    wrongTries++;
                    await onMistake();
                    if (wrongTries >= 2 && !answerWasRevealed) revealBtn.style.display = "inline-flex";
                    fbEl.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">
                            ❌ Eşleşmedi! ${answerWasRevealed ? `Lütfen doğru cevabı (<code>${q.correctAnswer}</code>) birebir yazın.` : "Tekrar deneyin veya 7 saniyede bir <strong>Harf Al</strong> butonunu kullanın."}
                        </div>`;
                }
            };

            checkBtn.addEventListener("click", checkTypedAnswer);
            inputEl.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    checkTypedAnswer();
                }
            });
            return;
        }

        // Çoktan Seçmeli (EN_TO_TR veya TR_TO_EN)
        quizBoxEl.innerHTML = `
            <div class="quiz-prompt-header">
                <small class="text-muted quiz-instruction-text">
                    ${q.type === "EN_TO_TR"
                ? `<strong>"${q.testedMeaningObj.context || "verilen"}"</strong> bağlamındaki Türkçe anlamını seçin:`
                : `Verilen Türkçe anlamın (<strong>${q.testedMeaningObj.context || "Genel"}</strong>) İngilizce karşılığını seçin:`}
                </small>
                <h2 class="quiz-prompt-word" style="display:flex;align-items:center;justify-content:center;gap:0.5rem;flex-wrap:wrap;">
                    <span>${q.promptTitle}</span>
                    ${q.type === "EN_TO_TR" ? `<button type="button" class="icon-btn" id="btn-quiz-speak-prompt" title="İngilizce Telaffuzu Dinle" style="padding:0.25rem 0.55rem;font-size:0.95rem;">🔊</button>` : ""}
                </h2>
                <p class="text-muted quiz-prompt-sub">${q.promptSub}</p>
            </div>

            <div class="quiz-options-grid">
                ${q.options.map((opt, idx) => `
                    <button type="button" class="quiz-option-btn" data-opt="${idx}">
                        <span class="quiz-key-badge">${idx + 1}</span>
                        <span class="quiz-option-label">${opt}</span>
                    </button>
                `).join("")}
            </div>
            <div class="quiz-kbd-hint">⌨️ Klavyeden <strong>1, 2, 3, 4</strong> tuşları ile hızlı seçim yapabilirsiniz</div>
            <div id="quiz-step-feedback" style="margin-top:0.75rem;"></div>
        `;

        if (q.type === "EN_TO_TR") {
            this.speakEnglish(q.termObj.term, { delayMs: 320 });
            document.getElementById("btn-quiz-speak-prompt")?.addEventListener("click", () => {
                this.speakEnglish(q.termObj.term, { force: true, delayMs: 120 });
            });
        }

        const fbEl = document.getElementById("quiz-step-feedback");
        const allOptionBtns = Array.from(quizBoxEl.querySelectorAll(".quiz-option-btn"));

        allOptionBtns.forEach(btn => {
            btn.addEventListener("click", async () => {
                if (answered || btn.disabled) return;
                const chosenIdx = parseInt(btn.getAttribute("data-opt"), 10);
                const chosenVal = q.options[chosenIdx];

                if (chosenVal === q.correctAnswer) {
                    answered = true;
                    this.clearActiveQuizListeners();
                    allOptionBtns.forEach(b => { b.disabled = true; });
                    btn.classList.add("correct");
                    if (q.type === "TR_TO_EN") {
                        this.speakEnglish(q.termObj.term);
                    }
                    fbEl.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(16,185,129,0.18);color:#34d399;">
                            ✅ <strong>Doğru!</strong> "${q.termObj.term}" = <strong>${q.testedMeaningObj.tr}</strong>
                        </div>`;
                    await onSuccess(wrongTries === 0);
                    if (typeof onAutoAdvance === "function") {
                        const advanceWait = (q.type === "TR_TO_EN" && !this.ttsMuted) ? 1050 : 260;
                        this._quizAutoAdvanceTimer = setTimeout(() => {
                            onAutoAdvance();
                        }, advanceWait);
                    }
                } else {
                    wrongTries++;
                    btn.classList.add("wrong");
                    btn.disabled = true;
                    await onMistake();
                    fbEl.innerHTML = `<div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">❌ Yanlış şık! Doğru seçeneği bulun.</div>`;
                }
            });
        });

        // 1, 2, 3, 4 klavye kısayolları ile şık seçimi
        this._activeQuizKeyHandler = (e) => {
            if (answered) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const activeTag = (document.activeElement?.tagName || "").toUpperCase();
            if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT" || document.activeElement?.isContentEditable) {
                return;
            }
            if (!document.body.contains(quizBoxEl) || quizBoxEl.offsetParent === null) return;

            let optIndex = -1;
            if (e.key === "1" || e.code === "Digit1" || e.code === "Numpad1") optIndex = 0;
            else if (e.key === "2" || e.code === "Digit2" || e.code === "Numpad2") optIndex = 1;
            else if (e.key === "3" || e.code === "Digit3" || e.code === "Numpad3") optIndex = 2;
            else if (e.key === "4" || e.code === "Digit4" || e.code === "Numpad4") optIndex = 3;

            if (optIndex >= 0) {
                const targetBtn = quizBoxEl.querySelector(`.quiz-option-btn[data-opt="${optIndex}"]`);
                if (targetBtn && !targetBtn.disabled) {
                    e.preventDefault();
                    targetBtn.click();
                }
            }
        };
        document.addEventListener("keydown", this._activeQuizKeyHandler);
    }

    // AŞAMA 1 & 2 İÇİN HAVUZDAN KARIŞIK, TEKİL YAN ANLAM ODAKLI TEST (ŞIKLI + YAZMALI)
    async renderMultipleChoiceQuiz(dayNumber, stageNum, stageItems, currentDecisions, questionTypeMode = null) {
        const overlay = document.getElementById("stage-modal-overlay");
        const body = document.getElementById("stage-modal-body");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const profile = await window.dbManager.get("settings", "profile");
        const userCefr = profile?.cefrLevel || "B1";
        const prefs = await window.dbManager.getProfilePrefs();
        const activeMode = questionTypeMode || prefs.stageQuizMode || "mixed";

        const isWordsStage = stageNum === 1;
        const targetCategory = isWordsStage ? "word" : "phrase";
        const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

        // Ustalaşılan kelimeleri testlerde gösterme (aşamanın tüm kelimeleri zaten ustalaşılmadıysa)
        const nonMasteredStageItems = stageItems.filter(si => si.status !== "mastered");
        const activeStageItems = nonMasteredStageItems.length > 0 ? nonMasteredStageItems : stageItems;

        const waitingPool = allVocab.filter(v =>
            v.category === targetCategory &&
            v.status !== "mastered" &&
            !activeStageItems.some(si => si.id === v.id)
        );

        const cefrMatchedPool = shuffle(waitingPool.filter(v => v.cefr === userCefr));
        const otherWaitingPool = shuffle(waitingPool.filter(v => v.cefr !== userCefr));
        const extraPoolItems = [...cefrMatchedPool, ...otherWaitingPool].slice(0, 5);

        const quizPool = shuffle([...activeStageItems, ...extraPoolItems]);
        const questions = quizPool.map((item, idx) =>
            this.buildVocabQuizQuestion(item, idx, allVocab, targetCategory, activeMode)
        );

        let qIndex = 0;
        let answeredCorrectly = false;

        const renderQuizStep = () => {
            const q = questions[qIndex];
            answeredCorrectly = false;
            let stepAdvanced = false;
            const isMC = q.type !== "WRITE_EN";
            const progressPct = Math.round(((qIndex + 1) / questions.length) * 100);

            const advanceStep = async () => {
                if (stepAdvanced) return;
                stepAdvanced = true;
                this.clearActiveQuizListeners();
                if (qIndex < questions.length - 1) {
                    qIndex++;
                    renderQuizStep();
                } else {
                    await window.gameEngine.completeVocabStage(dayNumber, stageNum, currentDecisions);
                    this.setMobileFocusMode(false);
                    overlay.style.display = "none";
                    this.showToast(`🎉 Aşama ${stageNum} Testi tamamlandı! Sonraki aşamanın kilidi açıldı.`);
                    await this.refreshAllViews();
                }
            };

            body.innerHTML = `
                <div class="focus-quiz-topbar">
                    <div class="focus-quiz-progress-wrap">
                        <div class="quiz-progress-track">
                            <div class="quiz-progress-fill" style="width:${progressPct}%"></div>
                        </div>
                        <span class="focus-quiz-counter">${qIndex + 1} / ${questions.length}</span>
                    </div>
                    <button type="button" class="btn btn-warning btn-sm focus-master-btn" id="btn-stage-quiz-master" title="Bu kelimede ustalaştım — bir daha testlerde gösterme">👑 Ustalaş</button>
                    <div class="scenario-pills quiz-mode-pills">
                        <button type="button" class="scenario-pill ${activeMode === "mixed" ? "active" : ""}" data-qmode="mixed">🔀 Karışık</button>
                        <button type="button" class="scenario-pill ${activeMode === "write_only" ? "active" : ""}" data-qmode="write_only">⌨️ Yazmalı</button>
                        <button type="button" class="scenario-pill ${activeMode === "mc_only" ? "active" : ""}" data-qmode="mc_only">🔘 Şıklı</button>
                    </div>
                </div>

                <div class="quiz-container-box ${isMC ? "quiz-mc-mode" : "quiz-write-mode"}" id="stage-quiz-box"></div>

                ${!isMC ? `
                <div class="form-actions" style="justify-content:flex-end;">
                    ${qIndex < questions.length - 1
                        ? `<button class="btn btn-primary" id="btn-next-quiz-q" disabled>Sonraki Soru (${qIndex + 2}/${questions.length}) ➔</button>`
                        : `<button class="btn btn-accent" id="btn-finish-quiz-stage" disabled>✅ Testi Bitir ve Sonraki Aşamayı Aç (+30 XP)</button>`}
                </div>` : ""}
            `;

            document.getElementById("btn-stage-quiz-master")?.addEventListener("click", async () => {
                await window.dbManager.updateWordSRS(q.termObj.id, "mastered");
                currentDecisions[q.termObj.id] = "mastered";
                this.showToast(`👑 "${q.termObj.term}" ustalaşıldı! Artık testlerde gösterilmeyecek.`);
                advanceStep();
            });

            body.querySelectorAll("[data-qmode]").forEach(mBtn => {
                mBtn.addEventListener("click", async () => {
                    this.clearActiveQuizListeners();
                    const nextMode = mBtn.getAttribute("data-qmode");
                    await window.dbManager.saveProfilePrefs({ stageQuizMode: nextMode });
                    this.renderMultipleChoiceQuiz(dayNumber, stageNum, stageItems, currentDecisions, nextMode);
                });
            });

            this.mountVocabQuestionBox(document.getElementById("stage-quiz-box"), q, {
                onSuccess: async (_firstTryOk = true, wasRevealed = false) => {
                    answeredCorrectly = true;
                    if (!wasRevealed) {
                        await window.dbManager.recordQuizAttempt(q.termObj.id, q.testedMeaningIndex, true);
                    }
                    const nextB = document.getElementById("btn-next-quiz-q");
                    const finB = document.getElementById("btn-finish-quiz-stage");
                    if (nextB) nextB.disabled = false;
                    if (finB) finB.disabled = false;
                },
                onMistake: async () => {
                    await window.dbManager.recordQuizAttempt(q.termObj.id, q.testedMeaningIndex, false);
                },
                onAutoAdvance: () => advanceStep()
            });

            const nextBtn = document.getElementById("btn-next-quiz-q");
            if (nextBtn) {
                nextBtn.addEventListener("click", () => {
                    if (!answeredCorrectly) return;
                    advanceStep();
                });
            }

            const finBtn = document.getElementById("btn-finish-quiz-stage");
            if (finBtn) {
                finBtn.addEventListener("click", () => {
                    if (!answeredCorrectly) return;
                    advanceStep();
                });
            }
        };

        renderQuizStep();
    }

    // AŞAMA 3: AKTİF ÇEVİRİ ARENASI (10 TÜRKÇE -> İNGİLİZCE CÜMLE + İPUÇLARI + DOĞRU YAZMADAN GEÇMEME KURALI)
    async renderStage3Arena(dayNumber, words, phrases) {
        const title = document.getElementById("stage-modal-title");
        const body = document.getElementById("stage-modal-body");
        const profile = await window.dbManager.get("settings", "profile");
        const userCefr = profile?.cefrLevel || "B1";

        title.textContent = `⚔️ Aktif Çeviri Arenası (10 Cümle • Seviye: ${userCefr})`;

        const shownSentencesHistory = new Set();

        const loadScenarioSentences = async (scenario) => {
            this.activeScenario = scenario;
            body.innerHTML = `<div style="padding:2rem;text-align:center;">⏳ Yapay Zeka "${scenario}" senaryosuna ve <strong>${userCefr}</strong> seviyesine uygun, günün 3 kelimesi ve 3 kalıbını içeren 10 cümleyi hazırlıyor...</div>`;
            const gen = await window.geminiService.generateArenaSentences(words, phrases, scenario, userCefr, Array.from(shownSentencesHistory));
            this.arenaSentences = gen.sentences;
            this.arenaSentences.forEach(s => shownSentencesHistory.add(s.turkish));
            this.arenaIndex = 0;
            renderCurrentQuestion();
        };

        const renderCurrentQuestion = () => {
            const currentQ = this.arenaSentences[this.arenaIndex];
            const totalQ = this.arenaSentences.length;
            let passedCurrentSentence = false;

            const starterWordsHint = currentQ.starterWords || ((currentQ.referenceEnglish || "").split(/\s+/).slice(0, 3).join(" ") + "...");
            const grammarTipHint = currentQ.grammarTip || `Bu cümlede "${(currentQ.targetTerms || []).join(", ")}" ifadesini doğal bağlamda kullanın.`;

            body.innerHTML = `
                <div class="arena-progress-header">
                    <div>
                        <span class="tag-badge tag-cefr">Seviye ${userCefr}</span>
                        <strong style="margin-left:0.4rem;">Soru ${this.arenaIndex + 1} / ${totalQ}</strong>
                        <span class="text-muted" style="margin-left:0.5rem;">Hedef İfadeler: </span>
                        ${(currentQ.targetTerms || []).map(t => `<span class="tag-badge tag-cefr">${t}</span>`).join(" ")}
                    </div>
                    <div class="scenario-pills">
                        ${["Günlük Hayat", "İş/Profesyonel", "Teknik/Yazılım"].map(sc => `
                            <button class="scenario-pill ${this.activeScenario === sc ? "active" : ""}" data-sc="${sc}">
                                ${sc}
                            </button>
                        `).join("")}
                    </div>
                </div>

                <div class="sentence-prompt-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <small class="text-muted">Aşağıdaki Türkçe cümleyi İngilizceye çevirin (Doğru çeviriyi tamamlayana kadar sonraki cümleye geçilemez):</small>
                        <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                            <button type="button" class="btn btn-warning btn-sm" id="btn-simplify-sentence" title="Bu cümleyi 4-5 kelimelik çok basit A1 seviyesine indir">
                                🐣 Basitleştir (Kolay Cümle)
                            </button>
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-suggest-another-sentence" title="Bu cümle yerine farklı bir cümle getir">
                                🔄 Başka Cümle Öner
                            </button>
                        </div>
                    </div>
                    <div class="sentence-tr-text">"${currentQ.turkish}"</div>
                    <small class="text-muted">💡 Anahtar İpucu: ${currentQ.hint || "Günün kelimelerini kullanmaya özen gösterin."}</small>

                    <div class="hints-toolbar">
                        <span class="text-muted" style="font-size:0.78rem;">Yardımcı İpuçları:</span>
                        <button type="button" class="hint-chip-btn" id="btn-hint-starter">🔤 İlk Kelimeler İpucu</button>
                        <button type="button" class="hint-chip-btn" id="btn-hint-grammar">📐 Gramer & Yapı İpucu</button>
                        <button type="button" class="hint-chip-btn" id="btn-hint-target">🎯 Hedef Kelime Anlamı</button>
                    </div>
                    <div id="hint-reveal-area" class="hint-reveal-box" style="display:none;"></div>
                </div>

                <div class="form-group">
                    <textarea id="arena-user-input" class="form-textarea" rows="3" placeholder="İngilizce çevirinizi buraya yazın..."></textarea>
                </div>

                <div class="form-actions" style="justify-content:space-between;">
                    <button class="btn btn-primary" id="btn-evaluate-sentence">🚀 Çevirimi Kontrol Et (3 Katmanlı AI)</button>
                    <div style="display:flex;gap:0.5rem;">
                        ${this.arenaIndex < totalQ - 1
                    ? `<button class="btn btn-secondary" id="btn-next-sentence" disabled title="Önce bu cümleyi doğru şekilde çevirmelisiniz">🔒 Sonraki Cümle (${this.arenaIndex + 2}/${totalQ}) ➔</button>`
                    : `<button class="btn btn-accent" id="btn-finish-arena" disabled title="Önce son cümleyi doğru şekilde çevirmelisiniz">🔒 10 Cümleyi Bitir & Boss Battle'ı Aç</button>`}
                    </div>
                </div>

                <div id="arena-feedback-container"></div>
            `;

            // 🐣 Basitleştir (Kolay Cümle) butonu
            document.getElementById("btn-simplify-sentence").addEventListener("click", async () => {
                const btnSimp = document.getElementById("btn-simplify-sentence");
                btnSimp.disabled = true;
                btnSimp.textContent = "⏳ Basitleştiriliyor...";
                try {
                    const simpRes = await window.geminiService.simplifySentence(currentQ, words, phrases);
                    if (simpRes?.sentence) {
                        shownSentencesHistory.add(simpRes.sentence.turkish);
                        this.arenaSentences[this.arenaIndex] = {
                            index: this.arenaIndex + 1,
                            ...simpRes.sentence
                        };
                        renderCurrentQuestion();
                        this.showToast("🐣 Cümle daha kolay A1 seviyesine indirildi!");
                    }
                } catch (err) {
                    this.showToast("❌ Basitleştirme hatası: " + err.message);
                    btnSimp.disabled = false;
                    btnSimp.textContent = "🐣 Basitleştir (Kolay Cümle)";
                }
            });

            // 🔄 Başka Cümle Öner butonu
            document.getElementById("btn-suggest-another-sentence").addEventListener("click", async () => {
                const btnSuggest = document.getElementById("btn-suggest-another-sentence");
                btnSuggest.disabled = true;
                btnSuggest.textContent = "⏳ Yeni Cümle Getiriliyor...";
                try {
                    shownSentencesHistory.add(currentQ.turkish);
                    const altRes = await window.geminiService.generateSingleAlternativeSentence(
                        words,
                        phrases,
                        this.activeScenario,
                        userCefr,
                        Array.from(shownSentencesHistory)
                    );
                    if (altRes?.sentence) {
                        shownSentencesHistory.add(altRes.sentence.turkish);
                        this.arenaSentences[this.arenaIndex] = {
                            index: this.arenaIndex + 1,
                            ...altRes.sentence
                        };
                        renderCurrentQuestion();
                        this.showToast("🔄 Yeni bir cümle önerildi!");
                    }
                } catch (err) {
                    this.showToast("❌ Yeni cümle önerilemedi: " + err.message);
                    btnSuggest.disabled = false;
                    btnSuggest.textContent = "🔄 Başka Cümle Öner";
                }
            });

            // İpucu butonları
            const hintBox = document.getElementById("hint-reveal-area");
            document.getElementById("btn-hint-starter").addEventListener("click", () => {
                hintBox.style.display = "block";
                hintBox.innerHTML = `🔤 <strong>Cümle Başlangıcı İpucu:</strong> <code>${starterWordsHint}</code>`;
            });
            document.getElementById("btn-hint-grammar").addEventListener("click", () => {
                hintBox.style.display = "block";
                hintBox.innerHTML = `📐 <strong>Gramer & Kurulum İpucu:</strong> ${grammarTipHint}`;
            });
            document.getElementById("btn-hint-target").addEventListener("click", () => {
                const allDayItems = [...words, ...phrases, ...(typeof DEFAULT_WORDS !== "undefined" ? DEFAULT_WORDS : [])];
                const details = (currentQ.targetTerms || []).map(tName => {
                    const found = allDayItems.find(x => x.term.toLowerCase() === tName.toLowerCase());
                    return found ? `<strong>${found.term}</strong> (${found.meanings[0].tr})` : `<strong>${tName}</strong>`;
                }).join(" • ");
                hintBox.style.display = "block";
                hintBox.innerHTML = `🎯 <strong>Kullanılacak Hedef İfadeler:</strong> ${details}`;
            });

            body.querySelectorAll(".scenario-pill").forEach(pill => {
                pill.addEventListener("click", () => loadScenarioSentences(pill.getAttribute("data-sc")));
            });

            document.getElementById("btn-evaluate-sentence").addEventListener("click", async () => {
                const userVal = document.getElementById("arena-user-input").value.trim();
                if (!userVal) {
                    this.showToast("⚠️ Lütfen önce İngilizce çevirinizi yazın.");
                    return;
                }
                const fbBox = document.getElementById("arena-feedback-container");
                fbBox.innerHTML = `<div class="feedback-banner">🤖 Çeviriniz 3 katmanlı olarak inceleniyor...</div>`;

                const evalRes = await window.geminiService.evaluateTranslation(
                    currentQ.turkish,
                    userVal,
                    currentQ.targetTerms || [],
                    currentQ.referenceEnglish || "",
                    this.activeScenario,
                    userCefr
                );

                await window.gameEngine.saveArenaResult(dayNumber, this.arenaIndex, {
                    ...evalRes,
                    userEnglish: userVal,
                    targetTerms: currentQ.targetTerms || []
                });
                await this.updateHUD();

                const missedList = Array.isArray(evalRes.missedTargets) ? evalRes.missedTargets : [];
                const isAccurateEnough = evalRes.score >= 75 && missedList.length === 0;

                if (isAccurateEnough) {
                    passedCurrentSentence = true;
                    const nextB = document.getElementById("btn-next-sentence");
                    const finB = document.getElementById("btn-finish-arena");
                    if (nextB) {
                        nextB.disabled = false;
                        nextB.className = "btn btn-primary";
                        nextB.innerHTML = `✅ Sonraki Cümle (${this.arenaIndex + 2}/${totalQ}) ➔`;
                    }
                    if (finB) {
                        finB.disabled = false;
                        finB.innerHTML = `🏁 10 Cümleyi Bitir & Boss Battle'ı Aç`;
                    }
                    this.showToast("🎯 Harika! Cümleyi doğru çevirdin, sonraki cümleye geçebilirsin.");
                } else {
                    passedCurrentSentence = false;
                    this.showToast("⚠️ Çeviride eksik veya hatalı kısım var! Lütfen düzeltip tekrar kontrol edin.");
                }

                const statusBanner = isAccurateEnough
                    ? `<div class="feedback-banner" style="background:rgba(16,185,129,0.2);color:#34d399;margin-bottom:0.75rem;">✅ <strong>Geçer Not Alındı (${evalRes.score}/100)!</strong> Sonraki cümleye geçebilirsiniz.</div>`
                    : `<div class="feedback-banner" style="background:rgba(239,68,68,0.2);color:#f87171;margin-bottom:0.75rem;">
                        🔒 <strong>Sonraki Cümle Kilitli (Puan: ${evalRes.score}/100):</strong> Doğru çeviriyi tam yazmadan diğer cümleye geçemezsiniz. Lütfen aşağıdaki düzeltmeyi inceleyip kutudaki cümlenizi güncelleyin ve tekrar <strong>"Çevirimi Kontrol Et"</strong> butonuna basın.
                       </div>`;

                fbBox.innerHTML = `
                    ${statusBanner}
                    <div class="three-layer-feedback">
                        <div class="feedback-layer">
                            <h4>1️⃣ Doğruluk Puanı (${evalRes.score}/100) & Gramer Düzeltmesi</h4>
                            <p>${evalRes.grammarFeedback}</p>
                            <p style="margin-top:0.35rem;"><strong>Doğru / İdeal Cümle:</strong> <code>${evalRes.correctedSentence}</code></p>
                        </div>
                        <div class="feedback-layer layer-native">
                            <h4>2️⃣ Native Touch (Doğal Kullanım Önerisi)</h4>
                            <p>${evalRes.nativeTouch}</p>
                        </div>
                        <div class="feedback-layer layer-alt">
                            <h4>3️⃣ Alternatif Versiyon (Resmi / Günlük Ton)</h4>
                            <p>${evalRes.alternativeVersion}</p>
                        </div>
                    </div>
                `;
            });

            const nextBtn = document.getElementById("btn-next-sentence");
            if (nextBtn) {
                nextBtn.addEventListener("click", () => {
                    if (!passedCurrentSentence) {
                        this.showToast("🔒 Lütfen önce mevcut cümleyi doğru şekilde çevirin!");
                        return;
                    }
                    this.arenaIndex++;
                    renderCurrentQuestion();
                });
            }

            const finishBtn = document.getElementById("btn-finish-arena");
            if (finishBtn) {
                finishBtn.addEventListener("click", async () => {
                    if (!passedCurrentSentence) {
                        this.showToast("🔒 Lütfen önce son cümleyi doğru şekilde çevirin!");
                        return;
                    }
                    await window.gameEngine.completeArenaStage(dayNumber);
                    this.setMobileFocusMode(false);
                    document.getElementById("stage-modal-overlay").style.display = "none";
                    this.showToast("⚔️ Aktif Çeviri Arenası tamamlandı! Aşama 4 (Boss Battle) kilidi açıldı!");
                    await this.refreshAllViews();
                });
            }
        };

        await loadScenarioSentences(this.activeScenario);
    }

    // AŞAMA 4: GÜN SONU HİKAYESİ (BOSS BATTLE) + KONFETİ & SEVİYE ATLAMA
    async renderStage4BossBattle(dayNumber, words, phrases) {
        const title = document.getElementById("stage-modal-title");
        const body = document.getElementById("stage-modal-body");
        const profile = await window.dbManager.get("settings", "profile");
        const userCefr = profile?.cefrLevel || "B1";
        title.textContent = `🐉 Gün Sonu Hikayesi (Boss Battle • Seviye: ${userCefr})`;

        body.innerHTML = `<div style="padding:2rem;text-align:center;">⏳ Günün 3 kelimesi ve 3 kalıbını (${userCefr} seviyesinde) tek bir hikayede birleştiren Boss Battle paragrafı hazırlanıyor...</div>`;
        const storyObj = await window.geminiService.generateBossStory(words, phrases, userCefr);

        const allTargets = [...words, ...phrases].map(t => t.term);

        body.innerHTML = `
            <div class="sentence-prompt-box">
                <span class="tag-badge tag-cefr">Bölüm Sonu Görevi • ${storyObj.title || "Daily Story"}</span>
                <p class="text-muted" style="margin-top:0.4rem;">Bu paragrafta bugün öğrendiğin tüm ifadeler (${allTargets.join(", ")}) yer alıyor. Paragrafın tamamını Türkçeye çevir:</p>
                <div class="sentence-tr-text" style="margin-top:0.75rem;line-height:1.65;">
                    "${storyObj.englishStory}"
                </div>
            </div>

            <div class="form-group">
                <label>Türkçe Çeviriniz:</label>
                <textarea id="boss-user-tr" class="form-textarea" rows="4" placeholder="Hikayenin Türkçe çevirisini buraya yazın..."></textarea>
            </div>

            <div class="form-actions">
                <button class="btn btn-primary" id="btn-submit-boss">⚔️ Hikaye Çevirisini Gönder & Günü Tamamla</button>
            </div>

            <div id="boss-feedback-area"></div>
        `;

        document.getElementById("btn-submit-boss").addEventListener("click", async () => {
            const userTr = document.getElementById("boss-user-tr").value.trim();
            if (!userTr) {
                this.showToast("⚠️ Lütfen hikayenin Türkçe çevirisini yazın.");
                return;
            }

            const fbArea = document.getElementById("boss-feedback-area");
            fbArea.innerHTML = `<div class="feedback-banner">🤖 Boss Battle çeviriniz değerlendiriliyor...</div>`;

            const evalRes = await window.geminiService.evaluateBossStory(
                storyObj.englishStory,
                storyObj.referenceTurkish,
                userTr
            );

            await window.gameEngine.completeBossStage(dayNumber, storyObj, evalRes);

            fbArea.innerHTML = `
                <div class="three-layer-feedback">
                    <div class="feedback-layer">
                        <h4>🏆 GÜN ${dayNumber} TAMAMLANDI! (Puan: ${evalRes.score}/100 • +100 XP)</h4>
                        <p>${evalRes.feedback}</p>
                        <p style="margin-top:0.5rem;"><strong>Referans Türkçe Çeviri:</strong> "${evalRes.idealTranslation}"</p>
                    </div>
                </div>
                <div class="form-actions" style="justify-content:flex-end;">
                    <button class="btn btn-accent" id="btn-celebrate-next-day">🎉 Haritaya Dön ve Gün ${dayNumber + 1}'e İlerle!</button>
                </div>
            `;

            this.launchConfetti();

            document.getElementById("btn-celebrate-next-day").addEventListener("click", async () => {
                this.setMobileFocusMode(false);
                document.getElementById("stage-modal-overlay").style.display = "none";
                this.selectedDayNumber = dayNumber + 1;
                await this.refreshAllViews();
                this.showToast(`🚀 Karakterin Gün ${dayNumber + 1} durağına ilerledi!`);
            });
        });
    }

    // =========================================================================
    // 3. GÜNLÜK SRS ISINMA TURU (3-7-21 GÜN + ÇOKLU ANLAM TESTİ) & HATA TELAFİ SINAVI
    // =========================================================================
    async openSRSWarmupModal() {
        const dueWords = await window.dbManager.getDueSRSWords();
        const allVocab = await window.dbManager.getAll("vocabulary");
        const pool = dueWords.length > 0 ? dueWords : allVocab.slice(0, 5);

        const overlay = document.getElementById("stage-modal-overlay");
        const badge = document.getElementById("stage-modal-badge");
        const title = document.getElementById("stage-modal-title");
        const body = document.getElementById("stage-modal-body");

        overlay.style.display = "flex";
        this.setMobileFocusMode(true);
        badge.textContent = "Aralıklı Tekrar (3 - 7 - 21 Gün SRS)";
        title.textContent = "🧠 Çoklu Anlam Isınma Turu";

        let idx = 0;
        const renderSRSCard = () => {
            if (idx >= pool.length) {
                body.innerHTML = `
                    <div style="text-align:center;padding:2rem;">
                        <h3>🎉 Günlük SRS Tekrar Turu Tamamlandı!</h3>
                        <p class="text-muted">Kelimelerin aralıklı tekrar tarihleri (3-7-21 gün) güncellendi.</p>
                        <button class="btn btn-primary" style="margin-top:1rem;" id="btn-close-srs-done">Haritaya Dön</button>
                    </div>
                `;
                document.getElementById("btn-close-srs-done").addEventListener("click", async () => {
                    this.setMobileFocusMode(false);
                    overlay.style.display = "none";
                    await this.refreshAllViews();
                });
                return;
            }

            const item = pool[idx];
            // Çoklu anlam testi: 1. anlam bilindiyse 2. veya 3. yan anlam sorulur
            const mIdx = (item.currentMeaningIndex || 0) % item.meanings.length;
            const targetMeaning = item.meanings[mIdx];

            body.innerHTML = `
                <div class="sentence-prompt-box">
                    <div style="display:flex;justify-content:space-between;">
                        <span class="tag-badge tag-cefr">${mIdx + 1}. Anlam Testi (${targetMeaning.context || "Genel"})</span>
                        <span>Kart ${idx + 1} / ${pool.length}</span>
                    </div>
                    <h2 style="font-size:1.8rem;margin:0.6rem 0;color:var(--accent-primary);">${item.term}</h2>
                    <p class="text-muted">Örnek Bağlam: "${targetMeaning.example}"</p>
                </div>

                <div id="srs-answer-box" style="display:none;margin-bottom:1rem;" class="feedback-layer">
                    <h4>🎯 ${mIdx + 1}. Anlamı (${targetMeaning.context}): ${targetMeaning.tr}</h4>
                    <p class="text-muted">${targetMeaning.exampleTr || ""}</p>
                </div>

                <div class="form-actions">
                    <button class="btn btn-secondary" id="btn-srs-reveal">👁️ Anlamı Göster</button>
                    <button class="btn btn-primary" id="btn-srs-knew">✅ Doğru Hatırladım (Sonraki Yan Anlama & SRS İlerlet)</button>
                    <button class="btn btn-danger" id="btn-srs-forgot">❌ Hatırlayamadım (3 Gün Sonraya Sıfırla)</button>
                </div>
            `;

            document.getElementById("btn-srs-reveal").addEventListener("click", () => {
                document.getElementById("srs-answer-box").style.display = "block";
            });

            document.getElementById("btn-srs-knew").addEventListener("click", async () => {
                await window.dbManager.recordQuizAttempt(item.id, mIdx, true);
                await window.dbManager.updateWordSRS(item.id, "srs_success");
                await window.dbManager.logDailyActivity(10, 0, null);
                idx++;
                renderSRSCard();
            });

            document.getElementById("btn-srs-forgot").addEventListener("click", async () => {
                await window.dbManager.recordQuizAttempt(item.id, mIdx, false);
                await window.dbManager.updateWordSRS(item.id, "srs_fail");
                idx++;
                renderSRSCard();
            });
        };

        renderSRSCard();
    }

    async openMistakeRecoveryExam() {
        const mistakes = await window.dbManager.getAll("mistakes");
        if (mistakes.length === 0) {
            this.showToast("🎉 Hata Kumbaranız boş! Henüz telafi gerektiren bir hata kaydınız yok.");
            return;
        }

        const overlay = document.getElementById("stage-modal-overlay");
        const badge = document.getElementById("stage-modal-badge");
        const title = document.getElementById("stage-modal-title");
        const body = document.getElementById("stage-modal-body");

        overlay.style.display = "flex";
        this.setMobileFocusMode(true);
        badge.textContent = "Hata Kumbarası Telafi Modu";
        title.textContent = "⚔️ Hata Telafi Sınavı";

        let idx = 0;
        const renderMistakeQ = () => {
            if (idx >= mistakes.length) {
                body.innerHTML = `
                    <div style="text-align:center;padding:2rem;">
                        <h3>🏆 Hata Telafi Sınavı Tamamlandı!</h3>
                        <p class="text-muted">Zayıf noktalarını başarıyla tekrar ettin.</p>
                        <button class="btn btn-primary" style="margin-top:1rem;" id="btn-close-mistake-exam">İstatistiklere Dön</button>
                    </div>
                `;
                document.getElementById("btn-close-mistake-exam").addEventListener("click", async () => {
                    this.setMobileFocusMode(false);
                    overlay.style.display = "none";
                    await this.renderStatsDashboard();
                });
                return;
            }

            const m = mistakes[idx];
            body.innerHTML = `
                <div class="sentence-prompt-box">
                    <span class="tag-badge tag-status-review">Hata Sayısı: ${m.errorCount}</span>
                    <h3 style="margin-top:0.5rem;">Hedef İfade: <span style="color:var(--accent-primary)">${m.term}</span> (${m.primaryMeaning})</h3>
                    <p class="text-muted" style="margin-top:0.35rem;">Önceki Hatalı Cümlen: "${m.lastMistakeExample || "-"}"</p>
                    <p class="text-muted">Koç Notu: ${m.lastFeedback || ""}</p>
                </div>
                <div class="form-group">
                    <label>"${m.term}" ifadesini doğru kullanarak yeni bir İngilizce cümle kur:</label>
                    <input type="text" id="mistake-retry-input" class="form-input" placeholder="Yeni İngilizce cümleniz..." />
                </div>
                <div class="form-actions">
                    <button class="btn btn-primary" id="btn-check-mistake-retry">✅ Kontrol Et & Kumbaradan Temizle</button>
                </div>
            `;

            document.getElementById("btn-check-mistake-retry").addEventListener("click", async () => {
                const val = document.getElementById("mistake-retry-input").value.trim();
                if (!val.toLowerCase().includes(m.term.toLowerCase().split(" ")[0])) {
                    this.showToast(`⚠️ Cümlenizde "${m.term}" ifadesini kullandığınızdan emin olun.`);
                    return;
                }
                await window.dbManager.delete("mistakes", m.termId);
                await window.dbManager.updateWordSRS(m.termId, "srs_success");
                await window.dbManager.logDailyActivity(20, 1, 95);
                this.showToast(`✨ "${m.term}" başarıyla telafi edildi ve Hata Kumbarasından çıkarıldı!`);
                idx++;
                renderMistakeQ();
            });
        };

        renderMistakeQ();
    }

    // =========================================================================
    // 4. KELİME HAVUZU LİSTESİ (SADE SATIR LİSTESİ + TIKLAYINCA ANLAM & İSTATİSTİK DETAYI)
    // =========================================================================
    async repairPlaceholderMeaningsIfNeeded(vocabList) {
        const hasPlaceholder = (item) =>
            (item.meanings || []).some(m =>
                (m.tr || "").includes("Birincil / Temel Anlam") ||
                (m.tr || "").includes("İş & Profesyonel Yan Anlamı") ||
                (m.tr || "").includes("(Birincil/Temel Anlam - Demo)")
            );

        for (const item of vocabList) {
            if (hasPlaceholder(item)) {
                try {
                    const realMeanings = await window.geminiService.enrichItemWithExtraMeanings(item);
                    if (realMeanings && realMeanings.length > 0) {
                        item.meanings = realMeanings;
                        await window.dbManager.updateWordMeanings(item.id, realMeanings);
                    }
                } catch (_) { }
            }
        }
    }

    // Öğenin Türünü Ayırt Et: 'word' (Kelime), 'phrasal' (Phrasal Verb), 'connector' (Bağlaç & Kalıp)
    classifyVocabItemType(item) {
        if (item.category === "word") return "word";
        const pos = (item.partOfSpeech || "").toLowerCase();
        if (pos.includes("phrasal")) return "phrasal";
        return "connector";
    }

    async renderVocabLibrary() {
        const all = await window.dbManager.getAll("vocabulary");
        await this.repairPlaceholderMeaningsIfNeeded(all);

        const query = (document.getElementById("vocab-search")?.value || "").toLowerCase().trim();
        const statusFilter = document.getElementById("vocab-filter-status")?.value || "all";
        const cefrFilter = document.getElementById("vocab-filter-cefr")?.value || "all";
        const sortOrder = document.getElementById("vocab-sort-order")?.value || "default";

        // 1. KURAL: Tüm Sekmelerde ve Filtrelerde Kaç Adet Olduğunu Dinamik Hesapla ve Göster
        const wordsAll = all.filter(v => this.classifyVocabItemType(v) === "word");
        const phrasalsAll = all.filter(v => this.classifyVocabItemType(v) === "phrasal");
        const connectorsAll = all.filter(v => this.classifyVocabItemType(v) === "connector");
        const mistakesAll = all.filter(v => (v.mistakeCount || 0) > 0);

        const setCnt = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };
        setCnt("cnt-tab-word", wordsAll.length);
        setCnt("cnt-tab-phrasal", phrasalsAll.length);
        setCnt("cnt-tab-connector", connectorsAll.length);
        setCnt("cnt-tab-mistakes", mistakesAll.length);
        setCnt("cnt-tab-all", all.length);

        // Aktif alt sekmeye göre baz havuz
        let subtabPool = all;
        if (this.activeVocabSubtab === "word") subtabPool = wordsAll;
        else if (this.activeVocabSubtab === "phrasal") subtabPool = phrasalsAll;
        else if (this.activeVocabSubtab === "connector") subtabPool = connectorsAll;
        else if (this.activeVocabSubtab === "mistakes") subtabPool = mistakesAll;

        // Statü ve CEFR açılır menülerinin içindeki sayıları da aktif sekmeye göre güncelle
        const statusSelect = document.getElementById("vocab-filter-status");
        if (statusSelect) {
            const stCounts = {
                all: subtabPool.length,
                new: subtabPool.filter(i => i.status === "new").length,
                learning: subtabPool.filter(i => i.status === "learning").length,
                review: subtabPool.filter(i => i.status === "review").length,
                mastered: subtabPool.filter(i => i.status === "mastered").length
            };
            const stTitles = {
                all: `Tüm SRS Statüleri (${stCounts.all})`,
                new: `🆕 Yeni (${stCounts.new})`,
                learning: `🌱 Öğreniliyor (${stCounts.learning})`,
                review: `🔄 Tekrar Bekleyen (${stCounts.review})`,
                mastered: `👑 Ustalaşıldı (${stCounts.mastered})`
            };
            Array.from(statusSelect.options).forEach(opt => {
                if (stTitles[opt.value]) opt.textContent = stTitles[opt.value];
            });
        }

        const cefrSelect = document.getElementById("vocab-filter-cefr");
        if (cefrSelect) {
            const cCounts = {
                all: subtabPool.length,
                A1: subtabPool.filter(i => i.cefr === "A1").length,
                A2: subtabPool.filter(i => i.cefr === "A2").length,
                B1: subtabPool.filter(i => i.cefr === "B1").length,
                B2: subtabPool.filter(i => i.cefr === "B2").length,
                C1: subtabPool.filter(i => i.cefr === "C1").length
            };
            Array.from(cefrSelect.options).forEach(opt => {
                if (opt.value === "all") opt.textContent = `Tüm Seviyeler (${cCounts.all})`;
                else if (cCounts[opt.value] !== undefined) opt.textContent = `${opt.value} (${cCounts[opt.value]})`;
            });
        }

        // Arama, Statü ve Seviye filtrelerini uygula
        let filtered = subtabPool.filter(item => {
            if (statusFilter !== "all" && item.status !== statusFilter) return false;
            if (cefrFilter !== "all" && item.cefr !== cefrFilter) return false;
            if (query) {
                const inTerm = item.term.toLowerCase().includes(query);
                const inMeanings = (item.meanings || []).some(m => (m.tr || "").toLowerCase().includes(query));
                return inTerm || inMeanings;
            }
            return true;
        });

        // 2. KURAL: Sıralama (En Çok Yanlış Yapılanlar, En Çok Sorulanlar, Alfabetik)
        if (sortOrder === "most_wrong" || this.activeVocabSubtab === "mistakes") {
            filtered = [...filtered].sort((a, b) => (b.mistakeCount || 0) - (a.mistakeCount || 0));
        } else if (sortOrder === "most_asked") {
            filtered = [...filtered].sort((a, b) =>
                ((b.correctCount || 0) + (b.mistakeCount || 0)) - ((a.correctCount || 0) + (a.mistakeCount || 0))
            );
        } else if (sortOrder === "az") {
            filtered = [...filtered].sort((a, b) => a.term.localeCompare(b.term));
        }

        // Filtre Özeti Çubuğu
        const summaryEl = document.getElementById("vocab-filter-summary");
        if (summaryEl) {
            const tabNames = {
                word: "📘 Kelimeler",
                phrasal: "🚀 Phrasal Verbler",
                connector: "🔗 Bağlaçlar & Kalıplar",
                mistakes: "⚠️ En Çok Yanlış Yapılanlar",
                all: "📚 Tüm Havuz"
            };
            summaryEl.innerHTML = `
                <span>Gösterilen Kategori: <strong>${tabNames[this.activeVocabSubtab] || "Liste"}</strong> — Filtreye uyan <strong>${filtered.length}</strong> kayıt listeleniyor (Toplam Havuz: <strong>${all.length}</strong>)</span>
                <span>📘 ${wordsAll.length} Kelime • 🚀 ${phrasalsAll.length} Phrasal Verb • 🔗 ${connectorsAll.length} Bağlaç/Kalıp • ⚠️ ${mistakesAll.length} Hatalı</span>
            `;
        }

        const statusLabels = {
            new: "Yeni",
            learning: "Öğreniliyor",
            review: "Tekrar",
            mastered: "Ustalaşıldı"
        };

        const typeBadges = {
            word: "📘 Kelime",
            phrasal: "🚀 Phrasal Verb",
            connector: "🔗 Bağlaç / Kalıp"
        };

        const container = document.getElementById("vocab-list-container");
        container.className = "vocab-simple-list";

        if (filtered.length === 0) {
            container.innerHTML = `<div class="glass-panel" style="text-align:center;padding:2rem;"><p class="text-muted">Bu filtrede henüz kayıt bulunmuyor.</p></div>`;
            return;
        }

        const visibleItems = filtered.slice(0, this.vocabRenderLimit);
        const hasMore = filtered.length > visibleItems.length;

        container.innerHTML = visibleItems.map(item => {
            const totalCorrect = item.correctCount || 0;
            const totalWrong = item.mistakeCount || 0;
            const totalAsked = totalCorrect + totalWrong;
            const meaningsList = item.meanings || [];
            const itemTypeKey = this.classifyVocabItemType(item);

            return `
                <div class="vocab-list-item" data-id="${item.id}">
                    <div class="vocab-row-summary">
                        <div class="vocab-row-left">
                            <span class="vocab-row-chevron">▸</span>
                            <strong class="vocab-row-term">${item.term}</strong>
                            <button type="button" class="icon-btn btn-speak-vocab" data-term="${(item.term || "").replace(/"/g, "&quot;")}" title="İngilizce Telaffuzu Dinle" style="padding:0.15rem 0.45rem;font-size:0.82rem;">🔊</button>
                            <span class="tag-badge tag-cefr">${item.cefr || "B1"}</span>
                            <span class="tag-badge">${typeBadges[itemTypeKey]}</span>
                        </div>
                        <div class="vocab-row-right">
                            <span class="stat-mini-pill" title="Toplam Sorulma / Doğru / Yanlış">
                                📊 ${totalAsked} Test • <span class="txt-ok">✓${totalCorrect}</span> / <span class="txt-err">✗${totalWrong}</span>
                            </span>
                            <span class="tag-badge tag-status-${item.status}">${statusLabels[item.status] || item.status}</span>
                        </div>
                    </div>

                    <div class="vocab-row-details" style="display:none;">
                        <div class="meanings-list">
                            ${meaningsList.map((m, idx) => {
                const mAsked = m.askedCount || 0;
                const mCorrect = m.correctCount || 0;
                const mWrong = m.wrongCount || 0;
                return `
                                    <div class="meaning-item">
                                        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                                            <span class="meaning-ctx">${idx + 1}. Anlam (${m.context || "Genel"})</span>
                                            <span class="meaning-stat-badge">
                                                Bu anlamla <strong>${mAsked}</strong> kez çıktı • Doğru: <strong class="txt-ok">${mCorrect}</strong> | Yanlış: <strong class="txt-err">${mWrong}</strong>
                                            </span>
                                        </div>
                                        <div style="margin-top:0.2rem;"><strong>${m.tr}</strong></div>
                                        ${m.example ? `<div class="meaning-ex">"${m.example}" ${m.exampleTr ? `— (${m.exampleTr})` : ""}</div>` : ""}
                                    </div>
                                `;
            }).join("")}
                        </div>

                        <div class="vocab-row-actions">
                            <span class="text-muted" style="font-size:0.78rem;">
                                SRS Kademe: ${item.srsStage || 0}/4 ${item.nextReviewDate ? `• Sonraki Tekrar: ${item.nextReviewDate}` : ""}
                            </span>
                            <div style="display:flex;gap:0.4rem;">
                                <button class="btn btn-accent btn-sm btn-ai-enrich-single" data-id="${item.id}" title="Bu kelimenin Türkçe anlamlarını ve 3-4 yan anlamını yapay zeka / sözlük ile yenile">
                                    ✨ Anlamları AI ile Yenile / Tamamla
                                </button>
                                <button class="btn btn-secondary btn-sm btn-quick-status" data-id="${item.id}">
                                    ${item.status === "mastered" ? "🔄 Tekrara Al" : "👑 Ustalaşıldı İşaretle"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join("") + (hasMore ? `
            <div style="text-align:center;padding:1rem;">
                <button type="button" class="btn btn-secondary" id="btn-vocab-load-more">
                    ➕ Daha Fazla Göster (${visibleItems.length} / ${filtered.length} gösteriliyor, +150 daha yükle)
                </button>
            </div>
        ` : "");

        const btnLoadMore = document.getElementById("btn-vocab-load-more");
        if (btnLoadMore) {
            btnLoadMore.addEventListener("click", () => {
                this.vocabRenderLimit += 150;
                this.renderVocabLibrary();
            });
        }

        // Satıra tıklayınca anlamları ve anlam bazlı test istatistiklerini aç/kapat
        container.querySelectorAll(".vocab-row-summary").forEach(row => {
            row.addEventListener("click", () => {
                const parent = row.closest(".vocab-list-item");
                const details = parent.querySelector(".vocab-row-details");
                const chevron = parent.querySelector(".vocab-row-chevron");
                const isOpen = details.style.display === "block";
                details.style.display = isOpen ? "none" : "block";
                chevron.textContent = isOpen ? "▸" : "▾";
                parent.classList.toggle("expanded", !isOpen);
            });
        });

        container.querySelectorAll(".btn-speak-vocab").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const term = btn.getAttribute("data-term");
                this.speakEnglish(term, { force: true });
            });
        });

        container.querySelectorAll(".btn-quick-status").forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const id = btn.getAttribute("data-id");
                const w = await window.dbManager.get("vocabulary", id);
                const nextAct = w.status === "mastered" ? "review_list" : "mastered";
                await window.dbManager.updateWordSRS(id, nextAct);
                await this.renderVocabLibrary();
                await this.updateHUD();
            });
        });

        container.querySelectorAll(".btn-ai-enrich-single").forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const id = btn.getAttribute("data-id");
                await this.enrichSingleWordWithAI(id, btn);
            });
        });
    }

    async enrichSingleWordWithAI(wordId, buttonEl = null) {
        const item = await window.dbManager.get("vocabulary", wordId);
        if (!item) return;

        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.textContent = "⏳ Ekleniyor...";
        }

        try {
            const newMeanings = await window.geminiService.enrichItemWithExtraMeanings(item);
            await window.dbManager.updateWordMeanings(wordId, newMeanings);
            this.showToast(`✨ "${item.term}" için toplam ${newMeanings.length} yan anlam ve örnek cümle eklendi!`);
            await this.renderVocabLibrary();
        } catch (err) {
            this.showToast("❌ Yan anlam ekleme hatası: " + err.message);
            if (buttonEl) {
                buttonEl.disabled = false;
                buttonEl.textContent = "✨ +Yan Anlamlar (AI)";
            }
        }
    }

    async handleBulkAIEnrichMeanings() {
        const all = await window.dbManager.getAll("vocabulary");
        const targets = all.filter(item => !item.meanings || item.meanings.length < 3);

        if (targets.length === 0) {
            this.showToast("✅ Havuzdaki tüm kelime ve bağlaçların zaten 3-4 yan anlamı mevcut!");
            return;
        }

        const btn = document.getElementById("btn-bulk-ai-enrich");
        if (btn) {
            btn.disabled = true;
            btn.textContent = `⏳ Yan Anlamlar Tamamlanıyor (0/${targets.length})...`;
        }

        let count = 0;
        // Canlı API kotasını aşmamak için ilk 8 tanesini canlı/hızlı tamamla, geri kalanları da zenginleştir
        const batch = targets.slice(0, 10);
        for (const item of batch) {
            const enriched = await window.geminiService.enrichItemWithExtraMeanings(item);
            await window.dbManager.updateWordMeanings(item.id, enriched);
            count++;
            if (btn) btn.textContent = `⏳ Yan Anlamlar Tamamlanıyor (${count}/${batch.length})...`;
        }

        if (btn) {
            btn.disabled = false;
            btn.textContent = "✨ Eksik Yan Anlamları AI ile Tamamla (3-4 Anlam)";
        }

        this.showToast(`🎉 ${count} kelime/bağlaç için 3-4 farklı bağlamda yan anlamlar otomatik eklendi!`);
        await this.renderVocabLibrary();
    }

    openAddWordModal(preset = "word") {
        document.getElementById("new-word-term").value = "";
        document.querySelectorAll("#new-word-meanings-list input").forEach(i => { i.value = ""; });
        this.applyAddModalPreset(preset);
        document.getElementById("add-word-modal-overlay").style.display = "flex";
    }

    applyAddModalPreset(preset) {
        document.querySelectorAll("#add-type-preset-pills .scenario-pill").forEach(p => {
            p.classList.toggle("active", p.getAttribute("data-preset") === preset);
        });

        const catEl = document.getElementById("new-word-category");
        const posEl = document.getElementById("new-word-pos");
        const termEl = document.getElementById("new-word-term");
        const titleEl = document.getElementById("add-modal-title");

        if (preset === "phrasal") {
            catEl.value = "phrase";
            posEl.value = "phrasal verb";
            termEl.placeholder = "Örn: figure out, put off, come up with, carry out, turn out...";
            if (titleEl) titleEl.textContent = "🚀 Yeni Phrasal Verb Ekle (Aşama 2 & Havuz)";
        } else if (preset === "connector") {
            catEl.value = "phrase";
            posEl.value = "connector / idiom";
            termEl.placeholder = "Örn: on the other hand, as long as, in terms of, regardless of...";
            if (titleEl) titleEl.textContent = "🔗 Yeni Bağlaç / Kalıp Ekle (Aşama 2 Atölyesi)";
        } else {
            catEl.value = "word";
            posEl.value = "verb / noun";
            termEl.placeholder = "Örn: run, address, scale, resilient, maintain...";
            if (titleEl) titleEl.textContent = "📘 Yeni Kelime Ekle (3-4 Yan Anlamlı)";
        }
    }

    async handleAIAutofillWord() {
        const term = document.getElementById("new-word-term").value.trim();
        if (!term) {
            this.showToast("⚠️ Lütfen önce İngilizce kelimeyi, phrasal verb'ü veya bağlacı yazın.");
            return;
        }
        const btn = document.getElementById("btn-ai-autofill-word");
        btn.disabled = true;
        btn.textContent = "⏳ AI 3-4 Anlam Dolduruyor...";

        try {
            const data = await window.geminiService.autofillWordDetails(term);
            document.getElementById("new-word-category").value = data.category === "phrase" ? "phrase" : "word";
            document.getElementById("new-word-pos").value = data.partOfSpeech || (term.includes(" ") ? "phrasal verb / connector" : "verb / noun");
            if (data.cefr) document.getElementById("new-word-cefr").value = data.cefr;

            const groups = document.querySelectorAll("#new-word-meanings-list .meaning-input-group");
            (data.meanings || []).slice(0, 4).forEach((m, idx) => {
                if (groups[idx]) {
                    groups[idx].querySelector(".m-tr").value = m.tr || "";
                    groups[idx].querySelector(".m-ctx").value = m.context || "Genel";
                    groups[idx].querySelector(".m-ex").value = m.example || "";
                    groups[idx].querySelector(".m-extr").value = m.exampleTr || "";
                }
            });
            this.showToast("✨ İfadenin 3-4 farklı bağlamdaki anlamları ve örnek cümleleri AI tarafından dolduruldu!");
        } catch (err) {
            this.showToast("❌ AI doldurma hatası: " + err.message);
        } finally {
            btn.disabled = false;
            btn.textContent = "✨ AI ile 3-4 Anlam Doldur";
        }
    }

    async handleSaveCustomWord() {
        const term = document.getElementById("new-word-term").value.trim();
        if (!term) {
            this.showToast("⚠️ İngilizce kelime alanı boş bırakılamaz.");
            return;
        }

        const category = document.getElementById("new-word-category").value;
        const pos = document.getElementById("new-word-pos").value.trim() || category;
        const cefr = document.getElementById("new-word-cefr").value;

        const meanings = [];
        document.querySelectorAll("#new-word-meanings-list .meaning-input-group").forEach(grp => {
            const tr = grp.querySelector(".m-tr").value.trim();
            const context = grp.querySelector(".m-ctx").value.trim() || "Genel";
            const example = grp.querySelector(".m-ex").value.trim() || `Example sentence with ${term}.`;
            const exampleTr = grp.querySelector(".m-extr").value.trim() || "";
            if (tr) {
                meanings.push({ tr, context, example, exampleTr });
            }
        });

        if (meanings.length === 0) {
            this.showToast("⚠️ En az 1 Türkçe anlam girmelisiniz.");
            return;
        }

        await window.dbManager.importBulkVocabulary([
            { term, category, partOfSpeech: pos, cefr, meanings }
        ]);

        document.getElementById("add-word-modal-overlay").style.display = "none";
        this.showToast(`✅ "${term}" kelime havuzuna eklendi!`);
        await this.renderVocabLibrary();
        await this.updateHUD();
    }

    // 🤖 Mevcut Havuzda Olmayan Kelimeleri / Phrasal Verbleri / Bağlaçları AI ile Bul ve Ekle
    async handleFindMissingWordsWithAI(buttonEl = null) {
        const profile = await window.dbManager.get("settings", "profile");
        const cefrLevel = document.getElementById("vocab-filter-cefr")?.value !== "all"
            ? document.getElementById("vocab-filter-cefr").value
            : (profile?.cefrLevel || "B1");

        const catType = this.activeVocabSubtab === "phrasal"
            ? "phrasal"
            : (this.activeVocabSubtab === "connector" ? "connector" : "word");
        const catLabel = catType === "phrasal" ? "Phrasal Verb" : (catType === "connector" ? "Bağlaç/Kalıp" : "Kelime");

        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.textContent = `⏳ AI Olmayan ${cefrLevel} ${catLabel} Arıyor...`;
        }

        try {
            const isLive = await window.geminiService.isLiveMode();
            if (!isLive) {
                const fallbackCat = catType === "word" ? "word" : "phrase";
                const addedPack = await window.dbManager.loadExtendedOxfordPack(cefrLevel, fallbackCat);
                if (addedPack > 0) {
                    this.showToast(`📦 Demo Modu: Hazır havuzda bulunmayan ${addedPack} adet ${cefrLevel} ${catLabel} eklendi! Sınırsız AI kelime üretimi için Gemini API Key girebilirsiniz.`);
                    await this.renderVocabLibrary();
                    await this.updateHUD();
                    return;
                }
                throw new Error("Sınırsız yeni kelime bulup eklemek için lütfen sağ üstten Gemini API Key girin.");
            }

            const existing = await window.dbManager.getAll("vocabulary");
            const existingTerms = existing.map(x => x.term);
            const items = await window.geminiService.generateBulkVocabularyPack(
                cefrLevel,
                catType,
                "Günlük Hayat, İş & İletişim",
                existingTerms,
                15
            );
            const added = await window.dbManager.importBulkVocabulary(items);
            this.showToast(`🤖 Yapay zeka havuzunda olmayan ${added} yeni ${cefrLevel} ${catLabel} buldu ve ekledi!`);
            await this.renderVocabLibrary();
            await this.updateHUD();
        } catch (err) {
            this.showToast("❌ " + err.message);
        } finally {
            if (buttonEl) {
                buttonEl.disabled = false;
                buttonEl.textContent = "🤖 Olmayan Kelimeleri AI ile Bul & Ekle";
            }
        }
    }

    async handleBulkVocabUpload(event) {
        const file = event.target.files?.[0];
        if (!file) return;

        const text = await file.text();
        let items = [];

        try {
            if (file.name.toLowerCase().endsWith(".json")) {
                items = JSON.parse(text);
            } else {
                // CSV satır ayrıştırıcı (term,pos,cefr,tr,example)
                const lines = text.split(/\r?\n/).filter(Boolean);
                for (let i = 1; i < lines.length; i++) {
                    const cols = lines[i].split(",");
                    if (cols[0]) {
                        items.push({
                            term: cols[0].trim(),
                            partOfSpeech: (cols[1] || "word").trim(),
                            cefr: (cols[2] || "B1").trim(),
                            tr: (cols[3] || "Anlam").trim(),
                            example: (cols[4] || "").trim()
                        });
                    }
                }
            }

            const added = await window.dbManager.importBulkVocabulary(items);
            this.showToast(added > 0
                ? `📥 Toplu yükleme tamamlandı: ${added} yeni kelime havuza eklendi!`
                : "ℹ️ Seçilen dosyadaki kelimeler zaten havuzunuzda mevcut veya okunabilir kayıt bulunamadı.");
            await this.renderVocabLibrary();
            await this.updateHUD();
        } catch (err) {
            this.showToast("❌ Dosya okuma hatası: " + err.message);
        } finally {
            event.target.value = "";
        }
    }

    // =========================================================================
    // 5. DETAYLI İSTATİSTİK & KARAKTER DASHBOARD + 14 GÜNLÜK TREND + ISI HARİTASI
    // =========================================================================
    async renderStatsDashboard() {
        const profile = await window.dbManager.get("settings", "profile");
        const vocab = await window.dbManager.getAll("vocabulary");
        const activities = await window.dbManager.getAll("activity");
        const mistakes = await window.dbManager.getAll("mistakes");

        const todayDate = new Date();
        const todayIso = todayDate.toISOString().split("T")[0];
        const actMap = new Map(activities.map(a => [a.date, a]));
        const todayRec = actMap.get(todayIso) || {};

        // 1. Karakter Bilgileri
        const lvl = profile?.level || 1;
        const xp = profile?.xp || 0;
        const xpInLevel = xp % 250;
        const pct = Math.min(100, Math.round((xpInLevel / 250) * 100));

        const rankTitles = ["Çırak Dilgezgin", "Kelime Avcısı", "Bağlaç Ustası", "Cümle Mimarı", "Akıcı Hitabet Şövalyesi", "Dil Büyücüsü"];
        document.getElementById("stats-avatar").textContent = profile?.avatar || "🧙‍♂️";
        document.getElementById("stats-level-badge").textContent = `Seviye ${lvl}`;
        document.getElementById("stats-char-title").textContent = rankTitles[Math.min(lvl - 1, rankTitles.length - 1)];
        document.getElementById("stats-xp-bar").style.width = `${pct}%`;
        document.getElementById("stats-xp-text").textContent = `${xpInLevel} / 250 XP sonraki seviyeye (Toplam: ${xp} XP)`;

        // 2. Bugünün Canlı Özeti
        const todayWords = Math.max(
            todayRec.wordsStudied || 0,
            Array.isArray(todayRec.wordIdsStudied) ? todayRec.wordIdsStudied.length : 0
        );
        const todayQuizQ = todayRec.quizAnswersCount || 0;
        const todaySentences = todayRec.sentencesCount || 0;
        const todayMastered = todayRec.masteredToday || 0;
        const todayXp = todayRec.xpEarned || 0;

        const todayDateLabel = todayDate.toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" });
        const todayBadgeEl = document.getElementById("stats-today-date");
        if (todayBadgeEl) todayBadgeEl.textContent = todayDateLabel;
        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

        setTxt("today-words-count", todayWords);
        setTxt("today-quiz-q-count", todayQuizQ);
        setTxt("today-sentences-count", todaySentences);
        setTxt("today-mastered-count", `+${todayMastered}`);
        setTxt("today-xp-count", `+${todayXp} XP`);

        // 3. Kapsamlı Kelime & Cümle Analiz Metrikleri
        const totalVocabCorrect = vocab.reduce((s, v) => s + (v.correctCount || 0), 0);
        const totalVocabWrong = vocab.reduce((s, v) => s + (v.mistakeCount || 0), 0);
        const totalQuizAnswers = totalVocabCorrect + totalVocabWrong;
        const vocabQuizAcc = totalQuizAnswers > 0 ? Math.round((totalVocabCorrect / totalQuizAnswers) * 100) : 0;

        const studiedWordsCount = vocab.filter(v =>
            (v.status && v.status !== "new") || (v.correctCount || 0) > 0 || (v.mistakeCount || 0) > 0
        ).length;
        const vocabCoveragePct = vocab.length > 0 ? Math.round((studiedWordsCount / vocab.length) * 100) : 0;

        const activeDaysList = activities.filter(a =>
            (a.xpEarned || 0) > 0 || (a.wordsStudied || 0) > 0 || (a.sentencesCount || 0) > 0 || (a.quizAnswersCount || 0) > 0
        );
        const activeDaysCount = Math.max(activeDaysList.length, (studiedWordsCount > 0 || (profile?.totalSentencesTranslated || 0) > 0) ? 1 : 0);

        const sumDailyWords = activeDaysList.reduce((s, a) => s + Math.max(a.wordsStudied || 0, Array.isArray(a.wordIdsStudied) ? a.wordIdsStudied.length : 0), 0);
        const sumDailyQuestions = activeDaysList.reduce((s, a) => s + (a.quizAnswersCount || 0), 0);
        const effectiveTotalWordsForAvg = Math.max(sumDailyWords, studiedWordsCount);
        const effectiveTotalQuestionsForAvg = Math.max(sumDailyQuestions, totalQuizAnswers);

        const dailyAvgWords = activeDaysCount > 0 ? (effectiveTotalWordsForAvg / activeDaysCount).toFixed(1) : "0";
        const dailyAvgQuestions = activeDaysCount > 0 ? (effectiveTotalQuestionsForAvg / activeDaysCount).toFixed(1) : "0";

        const sumTestsFromAct = activities.reduce((s, a) => s + (a.vocabTestsCompleted || 0), 0);
        const totalVocabTests = Math.max(profile?.totalVocabTestsCompleted || 0, sumTestsFromAct);

        const totalSent = profile?.totalSentencesTranslated || 0;
        const avgAcc = totalSent > 0 ? Math.round((profile.accuracySum || 0) / totalSent) : 0;
        const dailyAvgSentences = activeDaysCount > 0 ? (totalSent / activeDaysCount).toFixed(1) : "0";
        const totalSentSessions = Math.max(
            profile?.totalSentenceSessionsCompleted || 0,
            activities.reduce((s, a) => s + (a.sentenceSessionsCompleted || 0), 0)
        );
        const bestStreak = Math.max(profile?.bestStreak || 0, profile?.streak || 0);

        setTxt("stat-total-vocab-tests", `${totalVocabTests} Test`);
        setTxt("stat-total-quiz-answers", `${totalQuizAnswers} toplam soru çözüldü`);
        setTxt("stat-total-words-studied", `${studiedWordsCount} / ${vocab.length}`);
        setTxt("stat-words-coverage", `Havuzun %${vocabCoveragePct}'i çalışıldı`);
        setTxt("stat-daily-avg-words", `${dailyAvgWords}`);
        setTxt("stat-daily-avg-questions", `Ort. ${dailyAvgQuestions} soru / aktif gün`);
        setTxt("stat-vocab-quiz-acc", `%${vocabQuizAcc}`);
        setTxt("stat-vocab-correct-wrong", `${totalVocabCorrect} doğru • ${totalVocabWrong} yanlış`);
        setTxt("stat-total-sentences", totalSent);
        setTxt("stat-daily-avg-sentences", `Ort. ${dailyAvgSentences} cümle / aktif gün`);
        setTxt("stat-avg-accuracy", `%${avgAcc}`);
        setTxt("stat-sentence-sessions", `${totalSentSessions} cümle oturumu`);
        setTxt("stat-active-streak", `${profile?.streak || 0} Gün`);
        setTxt("stat-best-streak", `En iyi rekor: ${bestStreak} Gün`);
        setTxt("stat-active-days-count", `${activeDaysCount} Gün`);
        setTxt("stat-completed-days-sub", `${profile?.completedDaysCount || 0} harita günü tamamlandı`);

        // 4. Son 14 Günlük Çalışma Trend Grafiği (Tümü + Kelime / Cümle / Dinleme / Okunan Cümle / Telaffuz / Paragraf / XP)
        const totListening = activities.reduce((s, a) => s + (a.listeningCount || 0), 0);
        const totStories = activities.reduce((s, a) => s + (a.storiesReadCount || 0), 0);
        const totReadingSent = activities.reduce((s, a) => s + (a.readingSentencesCount || 0), 0);
        const totPron = activities.reduce((s, a) => s + (a.pronunciationCount || 0), 0);
        const totPara = activities.reduce((s, a) => s + (a.paragraphsCount || 0), 0);

        const modSummaryEl = document.getElementById("stats-all-modules-summary");
        if (modSummaryEl) {
            modSummaryEl.innerHTML = `
                <span class="stat-mini-pill">🎧 Dinleme: <strong>${totListening}</strong></span>
                <span class="stat-mini-pill">📖 Hikaye: <strong>${totStories}</strong> (${totReadingSent} cümle)</span>
                <span class="stat-mini-pill">🎙️ Telaffuz: <strong>${totPron}</strong></span>
                <span class="stat-mini-pill">📝 Paragraf: <strong>${totPara}</strong></span>
            `;
        }

        const last14 = [];
        for (let i = 13; i >= 0; i--) {
            const d = new Date(todayDate);
            d.setDate(todayDate.getDate() - i);
            const iso = d.toISOString().split("T")[0];
            const rec = actMap.get(iso) || {};
            const wCount = Math.max(rec.wordsStudied || 0, Array.isArray(rec.wordIdsStudied) ? rec.wordIdsStudied.length : 0);
            const sCount = rec.sentencesCount || 0;
            const lCount = rec.listeningCount || 0;
            const rCount = rec.readingSentencesCount || 0;
            const pCount = rec.pronunciationCount || 0;
            const paCount = rec.paragraphsCount || 0;
            last14.push({
                iso,
                label: d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }),
                isToday: i === 0,
                all: wCount + sCount + lCount + rCount + pCount + paCount,
                words: wCount,
                sentences: sCount,
                listening: lCount,
                reading: rCount,
                pronunciation: pCount,
                paragraphs: paCount,
                xp: rec.xpEarned || 0
            });
        }

        const metricMeta = {
            all: { unit: "etkinlik", color: "#10b981" },
            words: { unit: "kelime", color: "#10b981" },
            sentences: { unit: "cümle", color: "#6366f1" },
            listening: { unit: "dinleme", color: "#06b6d4" },
            reading: { unit: "okunan cümle", color: "#a855f7" },
            pronunciation: { unit: "telaffuz", color: "#ec4899" },
            paragraphs: { unit: "paragraf", color: "#f97316" },
            xp: { unit: "XP", color: "#f59e0b" }
        };

        const renderTrendChart = (metric = "all") => {
            const chartEl = document.getElementById("stats-14day-chart");
            const lineEl = document.getElementById("stats-14day-line-svg");
            const subEl = document.getElementById("trend-summary-subtitle");
            if (!chartEl) return;

            const meta = metricMeta[metric] || metricMeta.all;
            const vals = last14.map(d => d[metric] || 0);
            const maxVal = Math.max(...vals, 1);
            const sum14 = vals.reduce((a, b) => a + b, 0);
            const sum7 = vals.slice(-7).reduce((a, b) => a + b, 0);
            const avg7 = (sum7 / 7).toFixed(1);
            const unitLabel = meta.unit;
            const barColor = meta.color;

            if (subEl) {
                subEl.innerHTML = `Son 7 gün: <strong>${sum7} ${unitLabel}</strong> (günlük ort. <strong>${avg7}</strong>) • Son 14 gün: <strong>${sum14} ${unitLabel}</strong>`;
            }

            // SVG Çizgi / Alan İlerleme Grafiği
            if (lineEl) {
                const W = 700, H = 135, padX = 22, padY = 18;
                const stepX = (W - padX * 2) / (last14.length - 1);
                const pts = last14.map((d, idx) => {
                    const x = Math.round(padX + idx * stepX);
                    const y = Math.round(H - padY - ((d[metric] || 0) / maxVal) * (H - padY * 2));
                    return { x, y, v: d[metric] || 0, label: d.isToday ? "Bugün" : d.label, iso: d.iso };
                });
                const polyPts = pts.map(p => `${p.x},${p.y}`).join(" ");
                const areaPts = `${pts[0].x},${H - padY} ${polyPts} ${pts[pts.length - 1].x},${H - padY}`;
                lineEl.innerHTML = `
                    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:135px;display:block;overflow:visible;">
                        <defs>
                            <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stop-color="${barColor}" stop-opacity="0.32" />
                                <stop offset="100%" stop-color="${barColor}" stop-opacity="0.02" />
                            </linearGradient>
                        </defs>
                        <line x1="${padX}" y1="${H - padY}" x2="${W - padX}" y2="${H - padY}" stroke="rgba(148,163,184,0.25)" stroke-width="1" />
                        <line x1="${padX}" y1="${Math.round(H / 2)}" x2="${W - padX}" y2="${Math.round(H / 2)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="4 4" stroke-width="1" />
                        <polygon points="${areaPts}" fill="url(#trendAreaGrad)" />
                        <polyline points="${polyPts}" fill="none" stroke="${barColor}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
                        ${pts.map(p => `
                            <circle cx="${p.x}" cy="${p.y}" r="${p.v > 0 ? 4.5 : 2.5}" fill="${p.v > 0 ? barColor : "var(--border-color)"}" stroke="var(--bg-secondary)" stroke-width="1.5">
                                <title>${p.iso}: ${p.v} ${unitLabel}</title>
                            </circle>
                        `).join("")}
                    </svg>
                `;
            }

            chartEl.innerHTML = last14.map(d => {
                const v = d[metric] || 0;
                const hPct = v > 0 ? Math.max(8, Math.round((v / maxVal) * 100)) : 3;
                return `
                    <div class="trend-bar-col ${d.isToday ? "is-today" : ""}" title="${d.iso}: ${v} ${unitLabel}">
                        <span class="trend-bar-val">${v > 0 ? v : ""}</span>
                        <div class="trend-bar-track">
                            <div class="trend-bar-fill" style="height:${hPct}%;background:${v > 0 ? barColor : "var(--border-color)"};"></div>
                        </div>
                        <span class="trend-bar-date">${d.isToday ? "Bugün" : d.label}</span>
                    </div>
                `;
            }).join("");
        };

        const trendTabs = document.getElementById("stats-trend-tabs");
        if (trendTabs) {
            trendTabs.querySelectorAll("[data-trend]").forEach(btn => {
                btn.onclick = () => {
                    trendTabs.querySelectorAll("[data-trend]").forEach(b => b.classList.remove("active"));
                    btn.classList.add("active");
                    renderTrendChart(btn.getAttribute("data-trend"));
                };
            });
            const activeTab = trendTabs.querySelector(".scenario-pill.active")?.getAttribute("data-trend") || "all";
            renderTrendChart(activeTab);
        }

        // 5. Seviye Bazlı İlerleme (A1 – C1)
        const cefrEl = document.getElementById("stats-cefr-breakdown");
        if (cefrEl) {
            const levels = ["A1", "A2", "B1", "B2", "C1"];
            cefrEl.innerHTML = levels.map(lv => {
                const items = vocab.filter(v => (v.cefr || "B1") === lv);
                const totalL = items.length;
                const masteredL = items.filter(v => v.status === "mastered").length;
                const learningL = items.filter(v => v.status === "learning" || v.status === "review").length;
                const mPct = totalL > 0 ? Math.round((masteredL / totalL) * 100) : 0;
                const lPct = totalL > 0 ? Math.round((learningL / totalL) * 100) : 0;
                return `
                    <div class="dist-bar-row">
                        <div class="dist-bar-label">
                            <span><strong>${lv}</strong> <small class="text-muted">(${masteredL} ustalaşıldı • ${learningL} çalışılıyor / ${totalL})</small></span>
                            <span><strong>%${mPct}</strong></span>
                        </div>
                        <div class="dist-bar-track" style="display:flex;">
                            <div class="dist-bar-fill" style="width:${mPct}%;background:#10b981;border-radius:0;"></div>
                            <div class="dist-bar-fill" style="width:${lPct}%;background:#f59e0b;border-radius:0;"></div>
                        </div>
                    </div>
                `;
            }).join("");
        }

        // 6. Kelime Havuzu & Kategori Dağılımı
        const totalV = vocab.length || 1;
        const counts = {
            new: vocab.filter(v => v.status === "new").length,
            learning: vocab.filter(v => v.status === "learning").length,
            review: vocab.filter(v => v.status === "review").length,
            mastered: vocab.filter(v => v.status === "mastered").length
        };
        const catWord = vocab.filter(v => this.classifyVocabItemType(v) === "word");
        const catPhrasal = vocab.filter(v => this.classifyVocabItemType(v) === "phrasal");
        const catConn = vocab.filter(v => this.classifyVocabItemType(v) === "connector");

        const distChart = document.getElementById("vocab-distribution-chart");
        const rows = [
            { label: "👑 Ustalaşılan (Mastered)", count: counts.mastered, color: "#10b981" },
            { label: "🌱 Öğreniliyor (3-7-21 Gün SRS)", count: counts.learning, color: "#f59e0b" },
            { label: "🔄 Tekrar Bekleyen (Review)", count: counts.review, color: "#ef4444" },
            { label: "🆕 Yeni (New)", count: counts.new, color: "#06b6d4" }
        ];

        distChart.innerHTML = `
            <p class="text-muted" style="margin-bottom:0.85rem;">Toplam Havuz: <strong>${vocab.length}</strong> Kelime &amp; Kalıp</p>
            ${rows.map(r => {
            const wPct = Math.round((r.count / totalV) * 100);
            return `
                    <div class="dist-bar-row">
                        <div class="dist-bar-label">
                            <span>${r.label}</span>
                            <span>${r.count} (%${wPct})</span>
                        </div>
                        <div class="dist-bar-track">
                            <div class="dist-bar-fill" style="width:${wPct}%;background:${r.color};"></div>
                        </div>
                    </div>
                `;
        }).join("")}
            <div class="category-mini-summary">
                <span>📘 Kelime: <strong>${catWord.filter(v => v.status === "mastered").length}/${catWord.length}</strong></span>
                <span>🚀 Phrasal: <strong>${catPhrasal.filter(v => v.status === "mastered").length}/${catPhrasal.length}</strong></span>
                <span>🔗 Bağlaç: <strong>${catConn.filter(v => v.status === "mastered").length}/${catConn.length}</strong></span>
            </div>
        `;

        // 7. GitHub Tarzı Son 12 Haftalık (84 Gün) Aktivite Isı Haritası
        const heatmapEl = document.getElementById("activity-heatmap");
        let colsHtml = "";
        for (let col = 11; col >= 0; col--) {
            let boxesHtml = "";
            for (let row = 6; row >= 0; row--) {
                const d = new Date(todayDate);
                d.setDate(todayDate.getDate() - (col * 7 + row));
                const iso = d.toISOString().split("T")[0];
                const rec = actMap.get(iso);
                const xpVal = rec?.xpEarned || 0;
                const wVal = Math.max(rec?.wordsStudied || 0, Array.isArray(rec?.wordIdsStudied) ? rec.wordIdsStudied.length : 0);
                const sVal = rec?.sentencesCount || 0;
                const intensity = xpVal + wVal * 5 + sVal * 15;
                const lvlClass = intensity === 0 ? "lvl-0" : (intensity < 40 ? "lvl-1" : (intensity < 100 ? "lvl-2" : (intensity < 180 ? "lvl-3" : "lvl-4")));
                boxesHtml += `<div class="heat-box ${lvlClass}" title="${iso}: ${wVal} kelime, ${sVal} cümle, ${xpVal} XP"></div>`;
            }
            colsHtml += `<div class="heatmap-col">${boxesHtml}</div>`;
        }
        heatmapEl.innerHTML = colsHtml;

        // 8. Testlerde En Çok Zorlanılan Kelimeler (Top 6)
        const hardestEl = document.getElementById("stats-hardest-words-list");
        if (hardestEl) {
            const hardest = vocab
                .filter(v => (v.mistakeCount || 0) > 0 && v.status !== "mastered")
                .sort((a, b) => (b.mistakeCount || 0) - (a.mistakeCount || 0))
                .slice(0, 6);

            if (hardest.length === 0) {
                hardestEl.innerHTML = `<p class="text-muted">Harika gidiyorsun! Testlerde sık yanlış yaptığın bir kelime bulunmuyor.</p>`;
            } else {
                hardestEl.innerHTML = `<div class="hardest-words-grid">` + hardest.map(w => {
                    const tot = (w.correctCount || 0) + (w.mistakeCount || 0);
                    const acc = tot > 0 ? Math.round(((w.correctCount || 0) / tot) * 100) : 0;
                    return `
                        <div class="hardest-word-row">
                            <div>
                                <strong style="color:var(--accent-primary);">${w.term}</strong>
                                <span class="tag-badge tag-cefr" style="margin-left:0.3rem;">${w.cefr || "B1"}</span>
                                <div class="text-muted" style="font-size:0.78rem;">${w.meanings?.[0]?.tr || ""}</div>
                            </div>
                            <div style="text-align:right;">
                                <span class="tag-badge tag-status-review">${w.mistakeCount} yanlış</span>
                                <div class="text-muted" style="font-size:0.75rem;">Başarı: %${acc}</div>
                            </div>
                        </div>
                    `;
                }).join("") + `</div>`;
            }
        }

        // 9. Zayıf Noktalar (Cümle Hata Kumbarası)
        const mistakeContainer = document.getElementById("mistake-list-container");
        if (mistakes.length === 0) {
            mistakeContainer.innerHTML = `<p class="text-muted">Harika! Şu anda Hata Kumbaranızda bekleyen zayıf kelime veya kalıp bulunmuyor.</p>`;
        } else {
            mistakeContainer.innerHTML = mistakes
                .sort((a, b) => b.errorCount - a.errorCount)
                .map(m => `
                    <div class="mistake-item">
                        <div style="display:flex;justify-content:space-between;">
                            <strong>${m.term}</strong>
                            <span class="tag-badge tag-status-review">${m.errorCount} Hata</span>
                        </div>
                        <p class="text-muted" style="font-size:0.82rem;margin-top:0.25rem;">Anlamı: ${m.primaryMeaning}</p>
                        <p class="text-muted" style="font-size:0.8rem;margin-top:0.25rem;">Son Hata: "${m.lastMistakeExample || "-"}"</p>
                    </div>
                `).join("");
        }
    }

    // =========================================================================
    // 6. AYARLAR, GEMINI API KEY, TÜM MODELLERİ TARAMA VE JSON BACKUP / RESTORE
    // =========================================================================
    async checkFirstRunApiPrompt() {
        const isLive = await window.geminiService.isLiveMode();
        if (!isLive) {
            await this.openOnboardingModal();
        }
    }

    async openOnboardingModal() {
        const aiConfig = await window.geminiService.getConfig();
        document.getElementById("onboard-api-key").value = aiConfig.apiKey || "";
        this.populateModelSelectElement("onboard-ai-model", aiConfig.availableModels || [], aiConfig.model);
        document.getElementById("api-onboarding-modal").style.display = "flex";
    }

    populateModelSelectElement(selectId, modelsList, selectedModel) {
        const selectEl = document.getElementById(selectId);
        if (!selectEl) return;

        const defaultModels = [
            { id: "gemini-2.5-flash", displayName: "gemini-2.5-flash (Önerilen - Hızlı & Akıllı)" },
            { id: "gemini-2.5-pro", displayName: "gemini-2.5-pro (Derin Dil Analizi)" },
            { id: "gemini-2.0-flash", displayName: "gemini-2.0-flash" }
        ];

        const listToRender = (Array.isArray(modelsList) && modelsList.length > 0) ? modelsList : defaultModels;
        selectEl.innerHTML = listToRender.map(m => {
            const label = m.displayName && m.displayName !== m.id ? `${m.id} — ${m.displayName}` : m.id;
            return `<option value="${m.id}">${label}</option>`;
        }).join("");

        // Seçili model listede yoksa manuel ekle ki kaybolmasın
        if (selectedModel && !listToRender.some(m => m.id === selectedModel)) {
            const opt = document.createElement("option");
            opt.value = selectedModel;
            opt.textContent = selectedModel;
            selectEl.prepend(opt);
        }

        if (selectedModel) {
            selectEl.value = selectedModel;
        }
    }

    async scanAndPopulateModels(apiKeyInput, selectElementId, infoElementId) {
        const infoEl = document.getElementById(infoElementId);
        if (!apiKeyInput) {
            this.showToast("⚠️ Modelleri taramak için lütfen önce Gemini API Key kutusunu doldurun.");
            if (infoEl) infoEl.textContent = "⚠️ Lütfen önce yukarıdaki kutuya Google Gemini API Key girin.";
            return;
        }

        if (infoEl) infoEl.textContent = "⏳ Google sunucularındaki güncel Gemini modelleri taranıyor...";

        try {
            const models = await window.geminiService.fetchAvailableModels(apiKeyInput);
            if (models.length === 0) {
                throw new Error("Uygun içerik üretim modeli bulunamadı.");
            }

            const aiConfig = await window.geminiService.getConfig();
            const currentSelected = document.getElementById(selectElementId)?.value || aiConfig.model || models[0].id;

            // Hem Ayarlar hem Onboarding select kutularını güncelle ve IndexedDB'ye kaydet
            this.populateModelSelectElement("setting-ai-model", models, currentSelected);
            this.populateModelSelectElement("onboard-ai-model", models, currentSelected);

            await window.dbManager.put("settings", {
                ...aiConfig,
                key: "aiConfig",
                apiKey: apiKeyInput,
                availableModels: models,
                model: document.getElementById(selectElementId).value
            });

            if (infoEl) {
                infoEl.innerHTML = `<span style="color:var(--accent-primary);font-weight:700;">✅ Toplam ${models.length} güncel Gemini modeli bulundu ve listeye eklendi! İstediğiniz modeli seçebilirsiniz.</span>`;
            }
            this.showToast(`🔄 ${models.length} güncel Gemini modeli başarıyla tarandı!`);
        } catch (err) {
            if (infoEl) {
                infoEl.innerHTML = `<span style="color:var(--accent-danger);font-weight:700;">❌ ${err.message}</span>`;
            }
            this.showToast("❌ " + err.message);
        }
    }

    async loadSettingsForm() {
        const aiConfig = await window.geminiService.getConfig();
        const profile = await window.dbManager.get("settings", "profile");
        const cloudCfg = await window.dbManager.getCloudConfig();

        document.getElementById("setting-api-key").value = aiConfig.apiKey || "";
        this.populateModelSelectElement("setting-ai-model", aiConfig.availableModels || [], aiConfig.model || "gemini-2.5-flash");
        if (profile?.avatar) {
            document.getElementById("setting-avatar").value = profile.avatar;
        }
        const cefrSelect = document.getElementById("setting-cefr-level");
        if (cefrSelect && profile?.cefrLevel) {
            cefrSelect.value = profile.cefrLevel;
        }

        const setVer = document.getElementById("settings-version-badge");
        if (setVer) setVer.textContent = window.dbManager.getAppVersion();
    }

    async openPromptEditorModal() {
        const modal = document.getElementById("prompt-editor-modal");
        if (!modal) return;
        const defs = window.geminiService.getDefaultPromptTemplates();
        const aiCfg = await window.geminiService.getConfig();
        const saved = aiCfg?.customPrompts || {};

        ["arenaGenerate", "arenaAlternative", "arenaSimplify", "arenaEvaluate"].forEach(k => {
            const el = document.getElementById(`pe-${k}`);
            if (el) el.value = (saved[k] || "").trim() || defs[k] || "";
        });
        modal.style.display = "flex";
    }

    async savePromptEditorModal() {
        const defs = window.geminiService.getDefaultPromptTemplates();
        const customPrompts = {};
        ["arenaGenerate", "arenaAlternative", "arenaSimplify", "arenaEvaluate"].forEach(k => {
            const val = (document.getElementById(`pe-${k}`)?.value || "").trim();
            if (val && val !== (defs[k] || "").trim()) {
                customPrompts[k] = val;
            }
        });

        const existingCfg = await window.geminiService.getConfig();
        await window.dbManager.put("settings", {
            ...existingCfg,
            key: "aiConfig",
            customPrompts,
            updatedAt: new Date().toISOString()
        });

        document.getElementById("prompt-editor-modal").style.display = "none";
        await window.dbManager.syncToGitHubGist({ silent: true });
        this.showToast("🧠 Tüm AI prompt değişiklikleriniz kaydedildi!");
    }

    async saveSettingsForm() {
        const apiKey = document.getElementById("setting-api-key").value.trim();
        const model = document.getElementById("setting-ai-model").value;
        const avatar = document.getElementById("setting-avatar").value;
        const cefrLevel = document.getElementById("setting-cefr-level")?.value || "B1";
        const existingCfg = await window.geminiService.getConfig();

        await window.dbManager.put("settings", {
            ...existingCfg,
            key: "aiConfig",
            apiKey,
            model,
            preferredScenario: this.activeScenario,
            updatedAt: new Date().toISOString()
        });

        const profile = await window.dbManager.get("settings", "profile");
        if (profile) {
            profile.avatar = avatar;
            profile.cefrLevel = cefrLevel;
            await window.dbManager.put("settings", profile);
        }

        await window.gameEngine.updateTargetCefrLevel(cefrLevel);
        await this.updateHUD();
        await this.renderMapAndQuest();

        const syncRes = await window.dbManager.syncToGitHubGist({ silent: true });
        if (syncRes?.ok) {
            this.showToast(`☁️ Ayarlar, Gemini API Key ve ${cefrLevel} seviyeniz buluta kaydedildi!`);
        } else {
            this.showToast(`💾 Ayarlar ve ${cefrLevel} seviyeniz güncellendi!`);
        }
    }

    async openUsernamePromptModal(mandatory = false) {
        const modal = document.getElementById("username-prompt-modal");
        if (!modal) return;
        const grid = document.getElementById("modal-user-select-grid");
        const statusEl = document.getElementById("modal-user-status");
        const closeBtn = document.getElementById("btn-close-user-modal");
        const cfg = await window.dbManager.getCloudConfig();
        const allowedUsers = window.dbManager.getAllowedUsers();

        if (closeBtn) {
            closeBtn.style.display = (mandatory && !cfg.username) ? "none" : "inline-flex";
        }
        if (statusEl) {
            if (!cfg.githubToken) {
                statusEl.style.display = "block";
                statusEl.style.background = "rgba(245, 158, 11, 0.18)";
                statusEl.textContent = "⚠️ Bulut bağlantısı henüz yapılandırılmamış. Yönetici admin-key-generator.html ile cloudConfig.js oluşturmalıdır.";
            } else {
                statusEl.style.display = "none";
            }
        }

        if (grid) {
            grid.innerHTML = allowedUsers.map(displayName => {
                const isActive = cfg.displayName === displayName;
                return `
                    <button type="button" class="user-select-card ${isActive ? "active" : ""}" data-select-user="${displayName}">
                        <span class="user-select-avatar">👤</span>
                        <strong>${displayName}</strong>
                        <small>${isActive ? "✅ Aktif Profil" : "Seç ve Buluttan Yükle"}</small>
                    </button>
                `;
            }).join("");

            grid.querySelectorAll("[data-select-user]").forEach(btn => {
                btn.addEventListener("click", async () => {
                    const chosen = btn.getAttribute("data-select-user");
                    grid.querySelectorAll("button").forEach(b => { b.disabled = true; });
                    if (statusEl) {
                        statusEl.style.display = "block";
                        statusEl.style.background = "var(--bg-elevated)";
                        statusEl.textContent = `⏳ "${chosen}" bulut profili ve Gemini ayarları yükleniyor...`;
                    }
                    const ok = await this.handleSwitchUserProfile(chosen);
                    if (ok) {
                        modal.style.display = "none";
                        await this.checkFirstRunApiPrompt();
                    } else {
                        grid.querySelectorAll("button").forEach(b => { b.disabled = false; });
                        if (statusEl) {
                            statusEl.style.background = "rgba(239, 68, 68, 0.2)";
                            statusEl.textContent = "❌ Profil yüklenemedi. Lütfen internet bağlantınızı ve cloudConfig.js ayarını kontrol edin.";
                        }
                    }
                });
            });
        }

        modal.style.display = "flex";
    }

    async handleSwitchUserProfile(selectedUser) {
        try {
            const res = await window.dbManager.switchUserProfile(selectedUser);
            const overview = await window.gameEngine.init();
            this.selectedDayNumber = overview.currentDayNumber;
            await this.refreshAllViews();
            await this.loadSettingsForm();

            const msg = res.loadedFromCloud
                ? `☁️ "${res.displayName}" profili buluttan yüklendi!`
                : `✅ "${res.displayName}" bulut profili başlatıldı!`;
            this.showToast(msg);
            return true;
        } catch (err) {
            this.showToast("❌ " + err.message);
            return false;
        }
    }

    async handleGenerateEmbeddedToken() {
        const tokenInp = document.getElementById("setting-github-token");
        const gistInp = document.getElementById("setting-gist-id");
        const outBox = document.getElementById("embedded-token-output");
        const genBtn = document.getElementById("btn-generate-embedded-token");

        const cfg = await window.dbManager.getCloudConfig();
        const rawInputVal = tokenInp?.value.trim() || "";
        const rawToken = window.dbManager.cleanTokenInput(rawInputVal || cfg.githubToken);

        if (!rawToken) {
            if (outBox) {
                outBox.style.display = "block";
                outBox.style.background = "rgba(245, 158, 11, 0.18)";
                outBox.innerHTML = `
                    <div><strong>⚠️ Önce bir GitHub Token girmeniz gerekiyor</strong></div>
                    <small class="text-muted" style="display:block;margin-top:0.35rem;">
                        1. <a href="https://github.com/settings/tokens/new?scopes=gist&description=LinguaQuest+Sync" target="_blank" rel="noopener" style="color:var(--accent-info);font-weight:700;">Buraya tıklayıp</a> GitHub'da <code>gist</code> yetkili Classic Token oluşturun.<br>
                        2. Üretilen <code>ghp_...</code> token'ını yukarıdaki <strong>GitHub Personal Access Token</strong> kutusuna yapıştırın.<br>
                        3. Tekrar bu butona bastığınızda hem <strong>Tek Satırlık Paylaşım Anahtarı (LQKEY)</strong> hem de <strong>db.js Gömülü Kodu</strong> otomatik üretilir.
                    </small>
                `;
                outBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
            this.showToast("⚠️ Önce yukarıdaki kutuya gist yetkili GitHub Token girin.");
            return;
        }

        if (genBtn) {
            genBtn.disabled = true;
            genBtn.textContent = "⏳ Anahtar Üretiliyor...";
        }
        if (outBox) {
            outBox.style.display = "block";
            outBox.style.background = "var(--bg-elevated)";
            outBox.textContent = "⏳ GitHub Gist kontrol ediliyor / oluşturuluyor ve paylaşım anahtarı üretiliyor...";
            outBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }

        try {
            let gistId = window.dbManager.normalizeGistId(gistInp?.value.trim() || cfg.gistId);
            const activeFile = cfg.username ? window.dbManager.getUserGistFilename(cfg.username) : "";

            // Token'ı ve Gist ID'yi doğrula / yoksa otomatik gizli Gist oluştur
            const gist = await window.dbManager.findOrCreateGistId(rawToken, gistId, activeFile);
            gistId = gist.id;
            if (gistInp) gistInp.value = gistId;
            await window.dbManager.saveCloudConfig({ githubToken: rawToken, gistId, autoSync: true });
            await this.updateCloudStatusBadge();

            const syncKey = window.dbManager.encodeSyncKey(rawToken, gistId);
            const encoded = window.dbManager.encodeTokenForRepo(rawToken);
            const snippet = `const SHARED_GIST_CONFIG = {\n    encodedToken: "${encoded}",\n    gistId: "${gistId}"\n};`;

            const isWebHosted = window.location.protocol.startsWith("http");
            const inviteUrl = isWebHosted
                ? `${window.location.origin}${window.location.pathname}?lqkey=${encodeURIComponent(syncKey)}`
                : "";

            if (outBox) {
                outBox.style.background = "rgba(16, 185, 129, 0.14)";
                outBox.innerHTML = `
                    <div style="margin-bottom:0.65rem;">
                        <strong>✅ Ortak Anahtar (Key) ve Gömülü Kod Başarıyla Üretildi!</strong>
                        <div class="text-muted" style="font-size:0.8rem;margin-top:0.2rem;">Gist ID: <code>${gistId}</code></div>
                    </div>

                    <div style="margin-top:0.6rem;">
                        <strong style="font-size:0.86rem;">1️⃣ Tek Satırlık Paylaşım Anahtarı (En Kolay Yöntem — Kod Düzenlemeden)</strong>
                        <small class="text-muted" style="display:block;">Başka cihazda (telefon/arkadaş) <em>"Paylaşım Anahtarı (LQKEY) ile Hızlı Bağlan"</em> kutusuna yapıştırın:</small>
                        <pre style="margin-top:0.35rem;padding:0.55rem;background:var(--bg-secondary);border-radius:8px;overflow-x:auto;font-size:0.75rem;user-select:all;white-space:pre-wrap;">${syncKey}</pre>
                        <div class="form-actions" style="margin-top:0.45rem;">
                            <button type="button" class="btn btn-primary btn-sm" id="btn-copy-sync-key">🔑 Paylaşım Anahtarını (LQKEY) Kopyala</button>
                            ${inviteUrl ? `<button type="button" class="btn btn-accent btn-sm" id="btn-copy-invite-url">🔗 Tek Tıkla Davet Linkini Kopyala</button>` : ""}
                        </div>
                    </div>

                    <details style="margin-top:0.85rem;">
                        <summary style="cursor:pointer;font-weight:700;font-size:0.84rem;color:var(--text-primary);">
                            2️⃣ Kalıcı Tek-Hesap Kodu (<code>db.js</code> içine gömmek için)
                        </summary>
                        <small class="text-muted" style="display:block;margin-top:0.35rem;">Bu kodu <code>db.js</code> başındaki <code>SHARED_GIST_CONFIG</code> yerine yapıştırırsanız kimsenin anahtar girmesine gerek kalmaz:</small>
                        <pre style="margin-top:0.4rem;padding:0.6rem;background:var(--bg-secondary);border-radius:8px;overflow-x:auto;font-size:0.76rem;user-select:all;">${snippet}</pre>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-embedded-snippet" style="margin-top:0.45rem;">📋 db.js Kodunu Kopyala</button>
                    </details>
                `;

                document.getElementById("btn-copy-sync-key")?.addEventListener("click", async () => {
                    const ok = await this.copyTextReliable(syncKey);
                    this.showToast(ok ? "🔑 Paylaşım anahtarı (LQKEY) kopyalandı!" : "ℹ️ Yukarıdaki anahtarı seçip kopyalayabilirsiniz.");
                });

                document.getElementById("btn-copy-invite-url")?.addEventListener("click", async () => {
                    const ok = await this.copyTextReliable(inviteUrl);
                    this.showToast(ok ? "🔗 Tek tıkla davet linki panoya kopyalandı!" : "ℹ️ Link kopyalanamadı.");
                });

                document.getElementById("btn-copy-embedded-snippet")?.addEventListener("click", async () => {
                    const ok = await this.copyTextReliable(snippet);
                    this.showToast(ok ? "📋 db.js gömülü kodu panoya kopyalandı!" : "ℹ️ Kodu yukarıdaki kutudan seçip kopyalayabilirsiniz.");
                });
            }
            this.showToast("🔐 Ortak paylaşım anahtarı ve Gist başarıyla oluşturuldu!");
            this.renderCloudUserPills("cloud-users-pills").catch(() => { });
        } catch (err) {
            const fallbackGistId = window.dbManager.normalizeGistId(gistInp?.value.trim() || cfg.gistId);
            const fallbackKey = window.dbManager.encodeSyncKey(rawToken, fallbackGistId);
            const fallbackEncoded = window.dbManager.encodeTokenForRepo(rawToken);
            const fallbackSnippet = `const SHARED_GIST_CONFIG = {\n    encodedToken: "${fallbackEncoded}",\n    gistId: "${fallbackGistId}"\n};`;

            if (outBox) {
                outBox.style.background = "rgba(239, 68, 68, 0.18)";
                outBox.innerHTML = `
                    <div><strong>❌ GitHub Gist doğrulanamadı / oluşturulamadı:</strong> ${err.message}</div>
                    <small class="text-muted" style="display:block;margin-top:0.35rem;">
                        Not: Token oluştururken mutlaka <strong>Classic Personal Access Token</strong> seçip <code>gist</code> kutucuğunu işaretleyin
                        (<a href="https://github.com/settings/tokens/new?scopes=gist&description=LinguaQuest+Sync" target="_blank" rel="noopener" style="color:var(--accent-info);">Token Oluştur</a>).
                    </small>
                    <details style="margin-top:0.6rem;">
                        <summary style="cursor:pointer;font-size:0.82rem;font-weight:700;">Yine de çevrimdışı şifreli anahtarı göster</summary>
                        <pre style="margin-top:0.35rem;padding:0.5rem;background:var(--bg-secondary);border-radius:8px;font-size:0.74rem;white-space:pre-wrap;user-select:all;">${fallbackKey}</pre>
                        <pre style="margin-top:0.35rem;padding:0.5rem;background:var(--bg-secondary);border-radius:8px;font-size:0.74rem;user-select:all;">${fallbackSnippet}</pre>
                    </details>
                `;
            }
            this.showToast("❌ " + err.message);
        } finally {
            if (genBtn) {
                genBtn.disabled = false;
                genBtn.textContent = "🔐 Ortak Anahtar (Key) & Gömülü Kod Üret";
            }
        }
    }

    async handleCloudSyncAction(mode = "both") {
        const userInp = document.getElementById("setting-username");
        const tokenInp = document.getElementById("setting-github-token");
        const gistInp = document.getElementById("setting-gist-id");
        const banner = document.getElementById("cloud-sync-feedback");

        const existingCfg = await window.dbManager.getCloudConfig();
        const username = userInp?.value.trim() || existingCfg.username;
        const customToken = tokenInp?.value.trim() || "";
        const gistId = gistInp?.value.trim() || existingCfg.gistId;

        if (!username) {
            if (banner) {
                banner.style.display = "block";
                banner.style.background = "rgba(239, 68, 68, 0.2)";
                banner.textContent = "❌ Lütfen önce yukarıdan bir kullanıcı adı girin (ör. eren).";
            }
            this.showToast("⚠️ Önce kullanıcı adı girin.");
            return;
        }

        if (!existingCfg.githubToken && !customToken) {
            if (banner) {
                banner.style.display = "block";
                banner.style.background = "rgba(239, 68, 68, 0.2)";
                banner.textContent = "❌ GitHub Token bulunamadı (Ortak kod gömülü değilse yönetici token girin).";
            }
            this.showToast("⚠️ GitHub Token girin.");
            return;
        }

        await window.dbManager.saveCloudConfig({
            ...(customToken ? { githubToken: customToken } : {}),
            gistId,
            username,
            autoSync: true
        });

        if (banner) {
            banner.style.display = "block";
            banner.style.background = "var(--bg-elevated)";
            banner.textContent = `⏳ "${username}" profili GitHub Gist ile eşitleniyor...`;
        }

        try {
            let pushInfo = null;
            if (mode === "pull" || mode === "both") {
                await window.dbManager.pullFromGitHubGist({ silent: false, merge: true });
            }
            if (mode === "push" || mode === "both") {
                pushInfo = await window.dbManager.syncToGitHubGist({ silent: false });
            }

            const updatedCfg = await window.dbManager.getCloudConfig();
            if (gistInp && updatedCfg.gistId) {
                gistInp.value = updatedCfg.gistId;
            }

            const overview = await window.gameEngine.init();
            this.selectedDayNumber = overview.currentDayNumber;
            await this.refreshAllViews();
            await this.loadSettingsForm();

            if (banner) {
                banner.style.background = "rgba(16, 185, 129, 0.2)";
                const kb = pushInfo?.bytes ? ` (${(pushInfo.bytes / 1024).toFixed(1)} KB)` : "";
                banner.textContent = `✅ "${updatedCfg.username}" Profili Eşitlendi! Dosya: linguaquest_user_${updatedCfg.username}.json${kb} • Gist ID: ${updatedCfg.gistId}`;
            }
            this.showToast(`☁️ "${updatedCfg.username}" profili eşitlendi!`);
        } catch (err) {
            if (banner) {
                banner.style.display = "block";
                banner.style.background = "rgba(239, 68, 68, 0.2)";
                banner.textContent = `❌ Senkronizasyon Hatası: ${err.message}`;
            }
            this.showToast("❌ Bulut hatası: " + err.message);
        }
    }

    async testGeminiConnection() {
        await this.saveSettingsForm();
        const banner = document.getElementById("api-test-feedback");
        banner.style.display = "block";
        banner.style.background = "var(--bg-elevated)";
        banner.textContent = "⏳ Gemini REST API bağlantısı test ediliyor...";

        try {
            const isLive = await window.geminiService.isLiveMode();
            if (!isLive) {
                banner.textContent = "ℹ️ API anahtarı girilmediği için uygulama şu an Akıllı Demo Modunda çalışıyor.";
                return;
            }
            const activeCfg = await window.geminiService.getConfig();
            banner.textContent = `⏳ "${activeCfg.model}" modeli test ediliyor...`;
            const res = await window.geminiService.callGeminiJSON(
                "Return a JSON object with status ok.",
                "Respond with: {\"status\": \"OK\", \"message\": \"Gemini API bağlantısı başarılı!\"}"
            );
            banner.style.background = "rgba(16, 185, 129, 0.2)";
            banner.textContent = `✅ Bağlantı Başarılı (${activeCfg.model}): ${res.message || "Gemini modeli yanıt verdi!"}`;
        } catch (err) {
            banner.style.background = "rgba(239, 68, 68, 0.2)";
            banner.textContent = `❌ Bağlantı Hatası: ${err.message}`;
        }
    }

    async exportBackupFile() {
        const jsonStr = await window.dbManager.exportFullBackupJSON();
        const blob = new Blob([jsonStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateTag = new Date().toISOString().split("T")[0];
        a.href = url;
        a.download = `LinguaQuest_Tam_Yedek_${dateTag}.json`;
        a.click();
        URL.revokeObjectURL(url);
        this.showToast("📤 İlerleme ve kelime yedeğiniz (.json) başarıyla indirildi!");
    }

    async exportWordsOnlyFile() {
        const jsonStr = await window.dbManager.exportWordsOnlyJSON();
        const blob = new Blob([jsonStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateTag = new Date().toISOString().split("T")[0];
        a.href = url;
        a.download = `LinguaQuest_Kelime_Havuzu_${dateTag}.json`;
        a.click();
        URL.revokeObjectURL(url);
        this.showToast("🎁 Sadece kelime havuzunuz indirildi (İlerleme ve API Key dahil edilmedi)!");
    }

    async handleResetProgressKeepWords() {
        const ok = confirm("Tüm kelimeleriniz, phrasal verb'leriniz ve yan anlamlarınız KORUNACAK; ancak Gün ilerlemeniz, XP'niz, hata kumbaranız ve test istatistikleriniz sıfırlanacak. Emin misiniz?");
        if (!ok) return;

        const keptCount = await window.dbManager.resetProgressKeepWords();
        const overview = await window.gameEngine.init();
        this.selectedDayNumber = overview.currentDayNumber;
        await this.refreshAllViews();
        await this.renderStatsDashboard();
        this.showToast(`🧹 İlerleme sıfırlandı! ${keptCount} kelime ve yan anlamları sıfırdan başlamanız için korundu.`);
    }

    async importBackupFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            const content = await file.text();
            await window.dbManager.importFullBackupJSON(content);
            const overview = await window.gameEngine.init();
            this.selectedDayNumber = overview.currentDayNumber;
            await this.refreshAllViews();
            await this.loadSettingsForm();
            this.showToast("📥 Yedek / Kelime paketi başarıyla yüklendi!");
        } catch (err) {
            this.showToast("❌ Yedek yükleme hatası: " + err.message);
        } finally {
            event.target.value = "";
        }
    }

    async applySavedVocabLibraryPrefs() {
        const prefs = await window.dbManager.getProfilePrefs();
        const vp = prefs.vocabLibraryPrefs;
        if (!vp) return;
        if (vp.subtab) {
            this.activeVocabSubtab = vp.subtab;
            document.querySelectorAll("#vocab-subtabs .vocab-subtab-btn").forEach(b => {
                b.classList.toggle("active", b.getAttribute("data-subtab") === vp.subtab);
            });
        }
        const stEl = document.getElementById("vocab-filter-status");
        const cefrEl = document.getElementById("vocab-filter-cefr");
        const sortEl = document.getElementById("vocab-sort-order");
        if (stEl && vp.filterStatus) stEl.value = vp.filterStatus;
        if (cefrEl && vp.filterCefr) cefrEl.value = vp.filterCefr;
        if (sortEl && vp.sortOrder) sortEl.value = vp.sortOrder;
    }

    // =========================================================================
    // 6.A SERBEST CÜMLE PRATİĞİ (ÖN SEÇİM EKRANI + 3 KATMANLI AI ARENASI)
    // =========================================================================
    async renderSentencePracticeSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("sentence-practice-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const profile = await window.dbManager.get("settings", "profile");
        const prefs = await window.dbManager.getProfilePrefs();
        const savedSp = prefs.sentencePracticeConfig || {};

        const learningItems = allVocab.filter(v => v.status === "learning" || v.status === "review");
        const mistakeItems = allVocab.filter(v => (v.mistakeCount || 0) > 0 && v.status !== "mastered");
        const masteredItems = allVocab.filter(v => v.status === "mastered");

        const setupState = {
            sourcePool: savedSp.sourcePool || "learning", // 'random_all' | 'learning' | 'mistakes' | 'mastered'
            cefrLevel: savedSp.cefrLevel || profile?.cefrLevel || "B1", // 'MIXED' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1'
            topic: savedSp.topic || "Günlük Hayat",
            grammarTopic: savedSp.grammarTopic || "MIXED",
            count: savedSp.count || 5 // 5 | 10
        };

        const grammarTopicsList = [
            { id: "MIXED", label: "🔀 Karışık (Tüm Gramer Konuları)" },
            { id: "Simple Present (Geniş Zaman)", label: "Simple Present (Geniş Zaman)" },
            { id: "Present Continuous (Şimdiki Zaman)", label: "Present Continuous (Şimdiki Zaman)" },
            { id: "Simple Past (Geçmiş Zaman)", label: "Simple Past (Geçmiş Zaman)" },
            { id: "Past Continuous (Şimdiki Zamanın Hikayesi)", label: "Past Continuous (was/were + ing)" },
            { id: "Future Tense (will / be going to)", label: "Future (will / going to)" },
            { id: "Present Perfect (have/has + V3)", label: "Present Perfect (have/has + V3)" },
            { id: "Past Perfect (had + V3)", label: "Past Perfect (had + V3)" },
            { id: "Modals (can, could, must, should, might)", label: "Modals (can/must/should/might)" },
            { id: "Conditionals (If Clauses - Type 0, 1, 2, 3)", label: "Conditionals (If Clauses)" },
            { id: "Passive Voice (Edilgen Çatı)", label: "Passive Voice (Edilgen Çatı)" },
            { id: "Comparatives & Superlatives (Karşılaştırma)", label: "Comparatives & Superlatives" },
            { id: "Prepositions (in, on, at, for, since, by)", label: "Prepositions (in/on/at/for/since)" },
            { id: "Gerunds & Infinitives (doing / to do)", label: "Gerunds & Infinitives (V-ing / to V)" },
            { id: "Relative Clauses (who, which, that, where)", label: "Relative Clauses (who/which/that)" },
            { id: "Reported Speech (Dolaylı Anlatım)", label: "Reported Speech (Dolaylı Anlatım)" },
            { id: "Question Forms & Tag Questions (Soru Cümleleri)", label: "Question Forms (Soru Cümleleri)" },
            { id: "Articles & Quantifiers (a/an/the, some/any/much/many)", label: "Articles & Quantifiers (a/the/some)" },
            { id: "Conjunctions & Linking Words (although, because, however)", label: "Conjunctions (Bağlaçlar)" },
            { id: "Used to / Would (Geçmiş Alışkanlıklar)", label: "Used to / Would" }
        ];

        const drawSetup = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">ÖZEL ANTRENMAN MODU</span>
                    <h2>✍️ Cümle Çeviri Pratiği — Çalışma Alanını Seç</h2>
                    <p class="text-muted">Pratiğe başlamadan önce cümlelerin hangi kelimelerden, hangi seviyede ve hangi konuda üretileceğini belirleyin:</p>

                    <div class="setup-section-block">
                        <h4>1. Cümlelerde Hangi Kelimeler / Kalıplar Yer Alsın?</h4>
                        <div class="setup-choice-grid" data-group="sourcePool">
                            <button type="button" class="setup-choice-tile ${setupState.sourcePool === "learning" ? "active" : ""}" data-val="learning">
                                <strong><span>🌱 Öğrenilen Kelimeler</span> <span class="tag-badge">${learningItems.length}</span></strong>
                                <small>Şu an öğrenmekte olduğun ve tekrar bekleyen kelimeleri içeren cümleler</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${setupState.sourcePool === "random_all" ? "active" : ""}" data-val="random_all">
                                <strong><span>🎲 Karışık (Tüm Havuz)</span> <span class="tag-badge">${allVocab.length}</span></strong>
                                <small>Havuzdaki tüm kelime, phrasal verb ve bağlaçlardan rastgele seçilir</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${setupState.sourcePool === "mistakes" ? "active" : ""}" data-val="mistakes">
                                <strong><span>⚠️ En Çok Hata Yapılanlar</span> <span class="tag-badge tag-status-review">${mistakeItems.length}</span></strong>
                                <small>Testlerde ve çevirilerde yanlış yaptığın zayıf kelimelere odaklanır</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${setupState.sourcePool === "mastered" ? "active" : ""}" data-val="mastered">
                                <strong><span>👑 Ustalaşılanlar</span> <span class="tag-badge tag-status-mastered">${masteredItems.length}</span></strong>
                                <small>Bildiğin kelimeleri unutmamak için aktif cümle içinde kullan</small>
                            </button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. İngilizce Zorluk Seviyesi (CEFR)</h4>
                        <div class="scenario-pills" data-group="cefrLevel">
                            ${[
                    { id: "MIXED", label: "🔀 Karışık Seviye" },
                    { id: "A1", label: "A1 (Başlangıç)" },
                    { id: "A2", label: "A2 (Temel)" },
                    { id: "B1", label: "B1 (Orta)" },
                    { id: "B2", label: "B2 (İyi Orta)" },
                    { id: "C1", label: "C1 (İleri)" }
                ].map(lvl => `
                                <button type="button" class="scenario-pill ${setupState.cefrLevel === lvl.id ? "active" : ""}" data-val="${lvl.id}">
                                    ${lvl.label}
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Konu & Senaryo Seçimi</h4>
                        <div class="scenario-pills" data-group="topic">
                            ${[
                    "Karışık Konular",
                    "Günlük Hayat",
                    "İş/Profesyonel",
                    "Teknik/Yazılım",
                    "Seyahat & Kültür",
                    "Akademik & Tartışma"
                ].map(tp => `
                                <button type="button" class="scenario-pill ${setupState.topic === tp ? "active" : ""}" data-val="${tp}">
                                    ${tp}
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>4. Gramer Konusu (Karışık veya Tek Bir Konuya Odaklan)</h4>
                        <div class="scenario-pills" data-group="grammarTopic">
                            ${grammarTopicsList.map(g => `
                                <button type="button" class="scenario-pill ${setupState.grammarTopic === g.id ? "active" : ""}" data-val="${g.id}">
                                    ${g.label}
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>5. Cümle Sayısı</h4>
                        <div class="scenario-pills" data-group="count">
                            <button type="button" class="scenario-pill ${setupState.count === 5 ? "active" : ""}" data-val="5">5 Cümle (Hızlı Pratik)</button>
                            <button type="button" class="scenario-pill ${setupState.count === 10 ? "active" : ""}" data-val="10">10 Cümle (Tam Arena)</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.75rem;">
                        <button type="button" class="btn btn-primary" id="btn-launch-custom-sentence-practice">
                            🚀 Seçili Ayarlarla Cümle Pratiğini Başlat ➔
                        </button>
                    </div>
                </div>
            `;

            container.querySelectorAll("[data-group] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-group]").getAttribute("data-group");
                    let val = btn.getAttribute("data-val");
                    if (grp === "count") val = parseInt(val, 10);
                    setupState[grp] = val;
                    window.dbManager.saveProfilePrefs({ sentencePracticeConfig: { ...setupState } }).catch(() => { });
                    drawSetup();
                });
            });

            document.getElementById("btn-launch-custom-sentence-practice").addEventListener("click", () => {
                this.startCustomSentencePracticeSession(setupState);
            });
        };

        drawSetup();
    }

    async startCustomSentencePracticeSession(setupState) {
        this.setMobileFocusMode(true);
        const container = document.getElementById("sentence-practice-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

        let pool = allVocab;
        if (setupState.sourcePool === "learning") {
            const l = allVocab.filter(v => v.status === "learning" || v.status === "review");
            pool = l.length > 0 ? l : allVocab;
        } else if (setupState.sourcePool === "mistakes") {
            const m = allVocab.filter(v => (v.mistakeCount || 0) > 0).sort((a, b) => (b.mistakeCount || 0) - (a.mistakeCount || 0));
            pool = m.length > 0 ? m : allVocab;
        } else if (setupState.sourcePool === "mastered") {
            const ms = allVocab.filter(v => v.status === "mastered");
            pool = ms.length > 0 ? ms : allVocab;
        }

        if (setupState.cefrLevel !== "MIXED") {
            const byLvl = pool.filter(v => v.cefr === setupState.cefrLevel);
            if (byLvl.length >= 3) pool = byLvl;
        }

        const picked = shuffle(pool);
        const pickedWords = picked.filter(v => v.category === "word").slice(0, 3);
        const pickedPhrases = picked.filter(v => v.category === "phrase").slice(0, 3);

        const finalWords = pickedWords.length >= 3 ? pickedWords : shuffle(allVocab.filter(v => v.category === "word")).slice(0, 3);
        const finalPhrases = pickedPhrases.length >= 3 ? pickedPhrases : shuffle(allVocab.filter(v => v.category === "phrase")).slice(0, 3);
        const targetCefr = setupState.cefrLevel === "MIXED" ? "B1-B2 Karışık" : setupState.cefrLevel;

        container.innerHTML = `
            <div class="glass-panel practice-setup-card" style="text-align:center;padding:2.5rem;">
                ⏳ Yapay Zeka <strong>${setupState.topic}</strong> konusunda, <strong>${targetCefr}</strong> seviyesinde ve seçtiğiniz kelime grubundan (${[...finalWords, ...finalPhrases].map(x => x.term).join(", ")}) <strong>${setupState.count} cümle</strong> üretiyor...
            </div>
        `;

        const shownCustomHistory = new Set();
        const gen = await window.geminiService.generateArenaSentences(finalWords, finalPhrases, setupState.topic, targetCefr, [], setupState.grammarTopic || "MIXED");
        const sentences = (gen.sentences || []).slice(0, setupState.count);
        sentences.forEach(s => shownCustomHistory.add(s.turkish));
        let sIdx = 0;

        const renderStep = () => {
            const currentQ = sentences[sIdx];
            let passedCurrent = false;
            const starterHint = currentQ.starterWords || ((currentQ.referenceEnglish || "").split(/\s+/).slice(0, 3).join(" ") + "...");
            const grammarHint = currentQ.grammarTip || `Bu cümlede "${(currentQ.targetTerms || []).join(", ")}" ifadesini doğal bağlamda kullanın.`;

            container.innerHTML = `
                <div class="glass-panel practice-setup-card focus-quiz-card">
                    <div class="focus-quiz-topbar">
                        <button class="btn btn-secondary btn-sm focus-back-btn" id="btn-back-sentence-setup">← Çık</button>
                        <div class="focus-quiz-progress-wrap">
                            <div class="quiz-progress-track">
                                <div class="quiz-progress-fill" style="width:${Math.round(((sIdx + 1) / sentences.length) * 100)}%"></div>
                            </div>
                            <span class="focus-quiz-counter">${sIdx + 1} / ${sentences.length}</span>
                        </div>
                        <span class="tag-badge tag-cefr">${targetCefr}</span>
                    </div>
                    <div class="focus-target-tags" style="display:flex;gap:0.35rem;flex-wrap:wrap;margin-bottom:0.65rem;align-items:center;">
                        <span class="text-muted" style="font-size:0.78rem;">Hedef:</span>
                        ${(currentQ.targetTerms || []).map(t => `<span class="tag-badge">${t}</span>`).join(" ")}
                    </div>

                    <div class="sentence-prompt-box">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                            <small class="text-muted">Türkçe cümleyi İngilizceye çevirin (Doğru çeviriyi tamamlayana kadar sonraki cümleye geçilemez):</small>
                            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                                <button type="button" class="btn btn-warning btn-sm" id="btn-sp-simplify" title="Bu cümleyi 4-5 kelimelik çok basit A1 seviyesine indir">
                                    🐣 Basitleştir (Kolay Cümle)
                                </button>
                                <button type="button" class="btn btn-secondary btn-sm" id="btn-sp-suggest-another" title="Mevcut cümle yerine havuzdan farklı bir cümle öner">
                                    🔄 Başka Cümle Öner
                                </button>
                            </div>
                        </div>
                        <div class="sentence-tr-text">"${currentQ.turkish}"</div>
                        <small class="text-muted">💡 İpucu: ${currentQ.hint || ""}</small>

                        <div class="hints-toolbar">
                            <span class="text-muted" style="font-size:0.78rem;">Yardımcı İpuçları:</span>
                            <button type="button" class="hint-chip-btn" id="btn-sp-hint-starter">🔤 İlk Kelimeler</button>
                            <button type="button" class="hint-chip-btn" id="btn-sp-hint-grammar">📐 Gramer Yapısı</button>
                            <button type="button" class="hint-chip-btn" id="btn-sp-hint-target">🎯 Hedef Kelime Anlamı</button>
                        </div>
                        <div id="sp-hint-reveal" class="hint-reveal-box" style="display:none;"></div>
                    </div>

                    <div class="form-group">
                        <textarea id="sp-user-input" class="form-textarea" rows="3" placeholder="İngilizce çevirinizi buraya yazın..."></textarea>
                    </div>

                    <div class="form-actions" style="justify-content:space-between;">
                        <button class="btn btn-primary" id="btn-sp-evaluate">🚀 Çevirimi Kontrol Et (3 Katmanlı AI)</button>
                        <div>
                            ${sIdx < sentences.length - 1
                    ? `<button class="btn btn-secondary" id="btn-sp-next" disabled>🔒 Sonraki Cümle (${sIdx + 2}/${sentences.length}) ➔</button>`
                    : `<button class="btn btn-accent" id="btn-sp-finish" disabled>🔒 Pratiği Tamamla</button>`}
                        </div>
                    </div>

                    <div id="sp-feedback-box"></div>
                </div>
            `;

            document.getElementById("btn-back-sentence-setup").addEventListener("click", () => this.renderSentencePracticeSetup());

            // Enter ile kontrol et / doğruysa sonraki cümleye geç (Shift+Enter alt satır)
            document.getElementById("sp-user-input")?.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (passedCurrent) {
                        const nxt = document.getElementById("btn-sp-next") || document.getElementById("btn-sp-finish");
                        if (nxt && !nxt.disabled) nxt.click();
                    } else {
                        document.getElementById("btn-sp-evaluate")?.click();
                    }
                }
            });

            // 🐣 Basitleştir (Kolay Cümle) butonu
            document.getElementById("btn-sp-simplify").addEventListener("click", async () => {
                const btnSimp = document.getElementById("btn-sp-simplify");
                btnSimp.disabled = true;
                btnSimp.textContent = "⏳ Basitleştiriliyor...";
                try {
                    const simpRes = await window.geminiService.simplifySentence(currentQ, finalWords, finalPhrases);
                    if (simpRes?.sentence) {
                        shownCustomHistory.add(simpRes.sentence.turkish);
                        sentences[sIdx] = {
                            index: sIdx + 1,
                            ...simpRes.sentence
                        };
                        renderStep();
                        this.showToast("🐣 Cümle çok daha basit A1 seviyesine indirildi!");
                    }
                } catch (err) {
                    this.showToast("❌ Basitleştirme hatası: " + err.message);
                    btnSimp.disabled = false;
                    btnSimp.textContent = "🐣 Basitleştir (Kolay Cümle)";
                }
            });

            // 🔄 Başka Cümle Öner butonu (Seçili havuzdan yeni kelime/anlamlarla farklı cümle getirir)
            document.getElementById("btn-sp-suggest-another").addEventListener("click", async () => {
                const btnSuggest = document.getElementById("btn-sp-suggest-another");
                btnSuggest.disabled = true;
                btnSuggest.textContent = "⏳ Yeni Cümle Getiriliyor...";
                try {
                    shownCustomHistory.add(currentQ.turkish);
                    const repicked = shuffle(pool);
                    const altWords = repicked.filter(v => v.category === "word").slice(0, 3);
                    const altPhrases = repicked.filter(v => v.category === "phrase").slice(0, 3);
                    const useWords = altWords.length > 0 ? altWords : finalWords;
                    const usePhrases = altPhrases.length > 0 ? altPhrases : finalPhrases;

                    const altRes = await window.geminiService.generateSingleAlternativeSentence(
                        useWords,
                        usePhrases,
                        setupState.topic,
                        targetCefr,
                        Array.from(shownCustomHistory),
                        setupState.grammarTopic || "MIXED"
                    );
                    if (altRes?.sentence) {
                        shownCustomHistory.add(altRes.sentence.turkish);
                        sentences[sIdx] = {
                            index: sIdx + 1,
                            ...altRes.sentence
                        };
                        renderStep();
                        this.showToast("🔄 Yeni bir cümle önerildi!");
                    }
                } catch (err) {
                    this.showToast("❌ Yeni cümle önerilemedi: " + err.message);
                    btnSuggest.disabled = false;
                    btnSuggest.textContent = "🔄 Başka Cümle Öner";
                }
            });

            const hintBox = document.getElementById("sp-hint-reveal");
            document.getElementById("btn-sp-hint-starter").addEventListener("click", () => {
                hintBox.style.display = "block";
                hintBox.innerHTML = `🔤 <strong>Cümle Başlangıcı:</strong> <code>${starterHint}</code>`;
            });
            document.getElementById("btn-sp-hint-grammar").addEventListener("click", () => {
                hintBox.style.display = "block";
                hintBox.innerHTML = `📐 <strong>Gramer İpucu:</strong> ${grammarHint}`;
            });
            document.getElementById("btn-sp-hint-target").addEventListener("click", () => {
                const details = (currentQ.targetTerms || []).map(tName => {
                    const found = allVocab.find(x => x.term.toLowerCase() === tName.toLowerCase());
                    return found ? `<strong>${found.term}</strong> (${found.meanings[0].tr})` : `<strong>${tName}</strong>`;
                }).join(" • ");
                hintBox.style.display = "block";
                hintBox.innerHTML = `🎯 <strong>Hedef İfadeler:</strong> ${details}`;
            });

            document.getElementById("btn-sp-evaluate").addEventListener("click", async () => {
                const userVal = document.getElementById("sp-user-input").value.trim();
                if (!userVal) {
                    this.showToast("⚠️ Lütfen önce İngilizce çevirinizi yazın.");
                    return;
                }
                const fbBox = document.getElementById("sp-feedback-box");
                fbBox.innerHTML = `<div class="feedback-banner">🤖 Çeviriniz analiz ediliyor...</div>`;

                const evalRes = await window.geminiService.evaluateTranslation(
                    currentQ.turkish,
                    userVal,
                    currentQ.targetTerms || [],
                    currentQ.referenceEnglish || "",
                    setupState.topic,
                    targetCefr
                );

                await window.dbManager.logDailyActivity(15, 1, evalRes.score);
                await this.updateHUD();

                const missedList = Array.isArray(evalRes.missedTargets) ? evalRes.missedTargets : [];
                const isOk = evalRes.score >= 75 && missedList.length === 0;

                if (isOk) {
                    passedCurrent = true;
                    const nextB = document.getElementById("btn-sp-next");
                    const finB = document.getElementById("btn-sp-finish");
                    if (nextB) {
                        nextB.disabled = false;
                        nextB.className = "btn btn-primary";
                        nextB.innerHTML = `✅ Sonraki Cümle (${sIdx + 2}/${sentences.length}) ➔`;
                    }
                    if (finB) {
                        finB.disabled = false;
                        finB.innerHTML = `🏁 Cümle Pratiğini Tamamla (+50 XP)`;
                    }
                } else {
                    passedCurrent = false;
                    // Hata yapılan kelimeleri kaydet
                    for (const mName of missedList) {
                        const matched = allVocab.find(t => t.term.toLowerCase() === mName.toLowerCase());
                        if (matched) {
                            await window.dbManager.recordMistake(matched, userVal, evalRes.grammarFeedback);
                        }
                    }
                }

                fbBox.innerHTML = `
                    <div class="feedback-banner" style="background:${isOk ? "rgba(16,185,129,0.2);color:#34d399" : "rgba(239,68,68,0.2);color:#f87171"};margin-bottom:0.75rem;">
                        ${isOk ? `✅ Harika (${evalRes.score}/100)! Sonraki cümleye geçebilirsiniz.` : `🔒 Puan: ${evalRes.score}/100 — Doğru çeviriyi tam yazmadan sonraki cümleye geçemezsiniz. Lütfen düzeltip tekrar kontrol edin.`}
                    </div>
                    <div class="three-layer-feedback">
                        <div class="feedback-layer">
                            <h4>1️⃣ Doğruluk Puanı (${evalRes.score}/100) & Gramer Düzeltmesi</h4>
                            <p>${evalRes.grammarFeedback}</p>
                            <p style="margin-top:0.35rem;"><strong>İdeal Cümle:</strong> <code>${evalRes.correctedSentence}</code></p>
                        </div>
                        <div class="feedback-layer layer-native">
                            <h4>2️⃣ Native Touch (Doğal Kullanım)</h4>
                            <p>${evalRes.nativeTouch}</p>
                        </div>
                        <div class="feedback-layer layer-alt">
                            <h4>3️⃣ Alternatif Versiyon</h4>
                            <p>${evalRes.alternativeVersion}</p>
                        </div>
                    </div>
                `;
            });

            const nextBtn = document.getElementById("btn-sp-next");
            if (nextBtn) {
                nextBtn.addEventListener("click", () => {
                    if (!passedCurrent) return;
                    sIdx++;
                    renderStep();
                });
            }

            const finBtn = document.getElementById("btn-sp-finish");
            if (finBtn) {
                finBtn.addEventListener("click", async () => {
                    if (!passedCurrent) return;
                    await window.dbManager.logDailyActivity(50, 0, null, { sentenceSessionCompleted: true });
                    await this.updateHUD();
                    this.launchConfetti();
                    this.showToast("🎉 Serbest Cümle Pratiği başarıyla tamamlandı! (+50 XP)");
                    this.renderSentencePracticeSetup();
                });
            }
        };

        renderStep();
    }

    // =========================================================================
    // 6.B KELİME & KALIP HAVUZUNDAN TEST (ÖN SEÇİM EKRANI + ÇOKTAN SEÇMELİ ARENA)
    // =========================================================================
    async renderVocabTestSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("vocab-test-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const nonMasteredVocab = allVocab.filter(v => v.status !== "mastered");
        const prefs = await window.dbManager.getProfilePrefs();
        const savedVc = prefs.vocabTestConfig || {};

        const counts = {
            activeAll: nonMasteredVocab.length,
            learning: nonMasteredVocab.filter(v => v.status === "learning" || v.status === "review").length,
            mistakes: nonMasteredVocab.filter(v => (v.mistakeCount || 0) > 0).length,
            new: nonMasteredVocab.filter(v => v.status === "new").length,
            mastered: allVocab.filter(v => v.status === "mastered").length,
            word: nonMasteredVocab.filter(v => this.classifyVocabItemType(v) === "word").length,
            phrasal: nonMasteredVocab.filter(v => this.classifyVocabItemType(v) === "phrasal").length,
            connector: nonMasteredVocab.filter(v => this.classifyVocabItemType(v) === "connector").length
        };

        // Geriye dönük uyumluluk: eski tekil cefrMode varsa diziye çevir
        let initialCefrModes = ["ALL"];
        if (Array.isArray(savedVc.cefrModes) && savedVc.cefrModes.length > 0) {
            initialCefrModes = [...savedVc.cefrModes];
        } else if (savedVc.cefrMode && savedVc.cefrMode !== "ALL") {
            initialCefrModes = [savedVc.cefrMode];
        }

        const testConfig = {
            poolMode: savedVc.poolMode || "random_all", // 'random_all' | 'learning' | 'mistakes' | 'new' | 'mastered'
            categoryMode: savedVc.categoryMode || "all", // 'all' | 'word' | 'phrasal' | 'connector'
            cefrModes: initialCefrModes, // ['ALL'] veya ['A1', 'A2', ...] çoklu seçim
            questionTypeMode: savedVc.questionTypeMode || "mixed", // 'mixed' | 'write_only' | 'mc_only'
            questionCount: savedVc.questionCount !== undefined ? savedVc.questionCount : 10 // 10 | 20 | 30 | 0 (Sonsuz)
        };

        const drawTestSetup = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">ÖZEL KELİME & KALIP TESTİ</span>
                    <h2>🎯 Kelime & Kalıp Havuzundan Test — Hangi Alanda Çalışmak İstersin?</h2>
                    <p class="text-muted">Tüm seçimlerin profiline otomatik kaydedilir. Ustalaştığın kelimeler (özellikle seçmedikçe) testlerde karşına çıkmaz:</p>

                    <div class="setup-section-block">
                        <h4>1. Çalışmak İstediğiniz Havuz / Durum</h4>
                        <div class="setup-choice-grid" data-tgroup="poolMode">
                            <button type="button" class="setup-choice-tile ${testConfig.poolMode === "random_all" ? "active" : ""}" data-val="random_all">
                                <strong><span>🎲 Hepsinden Rastgele</span> <span class="tag-badge">${counts.activeAll}</span></strong>
                                <small>Ustalaşılanlar hariç tüm aktif havuzdan karışık sorar</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${testConfig.poolMode === "learning" ? "active" : ""}" data-val="learning">
                                <strong><span>🌱 Öğreniliyor & Tekrar</span> <span class="tag-badge tag-status-learning">${counts.learning}</span></strong>
                                <small>Şu an aktif olarak çalıştığın ve SRS tekrarı gelenler</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${testConfig.poolMode === "mistakes" ? "active" : ""}" data-val="mistakes">
                                <strong><span>⚠️ En Çok Hata Yapılanlar</span> <span class="tag-badge tag-status-review">${counts.mistakes}</span></strong>
                                <small>Daha önce testlerde veya cümlelerde yanlış yaptığın kelimeler</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${testConfig.poolMode === "new" ? "active" : ""}" data-val="new">
                                <strong><span>🆕 Hiç Sorulmamış (Yeni)</span> <span class="tag-badge tag-status-new">${counts.new}</span></strong>
                                <small>Henüz öğrenmeye başlamadığın yeni kelimeleri keşfet</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${testConfig.poolMode === "mastered" ? "active" : ""}" data-val="mastered">
                                <strong><span>👑 Ustalaşılanlar</span> <span class="tag-badge tag-status-mastered">${counts.mastered}</span></strong>
                                <small>Ustalaştığın kelimeleri tekrar yoklamak istersen seç</small>
                            </button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. Tür Seçimi (Kelime / Phrasal Verb / Bağlaç)</h4>
                        <div class="scenario-pills" data-tgroup="categoryMode">
                            <button type="button" class="scenario-pill ${testConfig.categoryMode === "all" ? "active" : ""}" data-val="all">📚 Tümü (${counts.activeAll})</button>
                            <button type="button" class="scenario-pill ${testConfig.categoryMode === "word" ? "active" : ""}" data-val="word">📘 Sadece Kelimeler (${counts.word})</button>
                            <button type="button" class="scenario-pill ${testConfig.categoryMode === "phrasal" ? "active" : ""}" data-val="phrasal">🚀 Sadece Phrasal Verbler (${counts.phrasal})</button>
                            <button type="button" class="scenario-pill ${testConfig.categoryMode === "connector" ? "active" : ""}" data-val="connector">🔗 Sadece Bağlaçlar & Kalıplar (${counts.connector})</button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Seviye Filtresi (CEFR — Birden Fazla Seçebilirsiniz)</h4>
                        <div class="scenario-pills" data-tgroup="cefrModes">
                            ${["ALL", "A1", "A2", "B1", "B2", "C1"].map(lvl => {
                const isActive = testConfig.cefrModes.includes(lvl);
                return `
                                <button type="button" class="scenario-pill ${isActive ? "active" : ""}" data-val="${lvl}">
                                    ${lvl === "ALL" ? "🔀 Tüm Seviyeler" : (isActive ? `✓ ${lvl}` : lvl)}
                                </button>
                                `;
            }).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>4. Soru Formatı (Yazmalı sorular yalnızca Öğreniliyor / Tekrar kelimelerinden gelir)</h4>
                        <div class="scenario-pills" data-tgroup="questionTypeMode">
                            <button type="button" class="scenario-pill ${testConfig.questionTypeMode === "mixed" ? "active" : ""}" data-val="mixed">🔀 Karışık (Şıklı + Yazmalı)</button>
                            <button type="button" class="scenario-pill ${testConfig.questionTypeMode === "write_only" ? "active" : ""}" data-val="write_only">⌨️ Sadece Yazmalı (Öğreniliyor / Tekrar)</button>
                            <button type="button" class="scenario-pill ${testConfig.questionTypeMode === "mc_only" ? "active" : ""}" data-val="mc_only">🔘 Sadece Çoktan Seçmeli</button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>5. Soru Sayısı</h4>
                        <div class="scenario-pills" data-tgroup="questionCount">
                            <button type="button" class="scenario-pill ${testConfig.questionCount === 10 ? "active" : ""}" data-val="10">10 Soru</button>
                            <button type="button" class="scenario-pill ${testConfig.questionCount === 20 ? "active" : ""}" data-val="20">20 Soru</button>
                            <button type="button" class="scenario-pill ${testConfig.questionCount === 30 ? "active" : ""}" data-val="30">30 Soru</button>
                            <button type="button" class="scenario-pill ${testConfig.questionCount === 0 ? "active" : ""}" data-val="0">∞ Sonsuz Mod</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.75rem;">
                        <button type="button" class="btn btn-primary" id="btn-launch-custom-vocab-test">
                            🎯 Seçili Havuzdan Testi Başlat ➔
                        </button>
                    </div>
                </div>
            `;

            container.querySelectorAll("[data-tgroup] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-tgroup]").getAttribute("data-tgroup");
                    let val = btn.getAttribute("data-val");

                    if (grp === "cefrModes") {
                        if (val === "ALL") {
                            testConfig.cefrModes = ["ALL"];
                        } else {
                            let next = testConfig.cefrModes.filter(x => x !== "ALL");
                            if (next.includes(val)) {
                                next = next.filter(x => x !== val);
                            } else {
                                next.push(val);
                            }
                            testConfig.cefrModes = next.length > 0 ? next : ["ALL"];
                        }
                    } else {
                        if (grp === "questionCount") val = parseInt(val, 10);
                        testConfig[grp] = val;
                    }

                    window.dbManager.saveProfilePrefs({
                        vocabTestConfig: {
                            ...testConfig,
                            cefrModes: [...testConfig.cefrModes]
                        }
                    }).catch(() => { });
                    drawTestSetup();
                });
            });

            document.getElementById("btn-launch-custom-vocab-test").addEventListener("click", () => {
                this.startCustomVocabTestSession(testConfig);
            });
        };

        drawTestSetup();
    }

    async startCustomVocabTestSession(testConfig) {
        const container = document.getElementById("vocab-test-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

        let pool = [...allVocab];

        // Ustalaşılan kelimeler yalnızca açıkça "👑 Ustalaşılanlar" seçildiyse gösterilir
        if (testConfig.poolMode === "mastered") {
            pool = pool.filter(v => v.status === "mastered");
        } else {
            pool = pool.filter(v => v.status !== "mastered");
        }

        if (testConfig.categoryMode !== "all") {
            pool = pool.filter(v => this.classifyVocabItemType(v) === testConfig.categoryMode);
        }

        const cefrList = Array.isArray(testConfig.cefrModes) && testConfig.cefrModes.length > 0
            ? testConfig.cefrModes
            : (testConfig.cefrMode && testConfig.cefrMode !== "ALL" ? [testConfig.cefrMode] : ["ALL"]);

        if (!cefrList.includes("ALL")) {
            pool = pool.filter(v => cefrList.includes(v.cefr));
        }

        if (testConfig.poolMode === "learning") {
            pool = pool.filter(v => v.status === "learning" || v.status === "review");
        } else if (testConfig.poolMode === "mistakes") {
            pool = pool.filter(v => (v.mistakeCount || 0) > 0).sort((a, b) => (b.mistakeCount || 0) - (a.mistakeCount || 0));
        } else if (testConfig.poolMode === "new") {
            pool = pool.filter(v => v.status === "new");
        }

        // Yazmalı test seçildiyse yalnızca "Öğreniliyor / Tekrar" durumundaki kelimeleri dahil et
        if (testConfig.questionTypeMode === "write_only") {
            pool = pool.filter(v => v.status === "learning" || v.status === "review");
            if (pool.length === 0) {
                this.showToast("⚠️ Yazmalı test yalnızca 'Öğreniliyor / Tekrar' durumundaki kelimelerden oluşturulur. Önce şıklı testle birkaç kelime çalışın.");
                return;
            }
        }

        if (pool.length === 0) {
            this.showToast("⚠️ Seçtiğiniz filtre kombinasyonunda henüz kelime bulunmuyor. Lütfen başka bir alan seçin.");
            return;
        }

        const isInfinite = testConfig.questionCount === 0;
        const batchSize = isInfinite ? Math.min(25, pool.length) : testConfig.questionCount;
        const catFilter = testConfig.categoryMode === "word" ? "word" : (testConfig.categoryMode === "all" ? "all" : "phrase");
        const buildBatch = () => {
            const selectedItems = (testConfig.poolMode === "mistakes" ? pool : shuffle(pool)).slice(0, batchSize);
            return selectedItems.map((item, idx) =>
                this.buildVocabQuizQuestion(item, idx, allVocab, catFilter, testConfig.questionTypeMode || "mixed")
            );
        };
        let questions = buildBatch();

        this.setMobileFocusMode(true);

        let qIdx = 0;
        let totalSolved = 0;
        let correctTotal = 0;
        let answered = false;

        const renderQ = () => {
            const q = questions[qIdx];
            answered = false;
            let stepAdvanced = false;
            const isMC = q.type !== "WRITE_EN";
            const progressPct = isInfinite ? 100 : Math.round(((qIdx + 1) / questions.length) * 100);

            const advanceStep = async () => {
                if (stepAdvanced) return;
                stepAdvanced = true;
                this.clearActiveQuizListeners();
                totalSolved++;
                if (isInfinite) {
                    if (totalSolved % 5 === 0) {
                        await window.dbManager.logDailyActivity(10, 0, null);
                        await this.updateHUD();
                    }
                    if (qIdx < questions.length - 1) {
                        qIdx++;
                    } else {
                        questions = buildBatch();
                        qIdx = 0;
                    }
                    renderQ();
                    return;
                }
                if (qIdx < questions.length - 1) {
                    qIdx++;
                    renderQ();
                } else {
                    await window.dbManager.logDailyActivity(35, 0, null, { vocabTestCompleted: true });
                    await this.updateHUD();
                    this.launchConfetti();
                    this.showToast(`🎉 Test tamamlandı! (${correctTotal}/${questions.length} ilk denemede doğru • +35 XP)`);
                    this.renderVocabTestSetup();
                }
            };

            container.innerHTML = `
                <div class="glass-panel practice-setup-card focus-quiz-card">
                    <div class="focus-quiz-topbar">
                        <button class="btn btn-secondary btn-sm focus-back-btn" id="btn-back-vocab-test-setup">← Çık</button>
                        <div class="focus-quiz-progress-wrap">
                            <div class="quiz-progress-track">
                                <div class="quiz-progress-fill" style="width:${progressPct}%"></div>
                            </div>
                            <span class="focus-quiz-counter">${isInfinite ? `∞ Soru #${totalSolved + 1} (✓${correctTotal})` : `${qIdx + 1} / ${questions.length}`}</span>
                        </div>
                        <button type="button" class="btn btn-warning btn-sm focus-master-btn" id="btn-custom-quiz-master" title="Bu kelimede ustalaştım — bir daha testlerde gösterme">👑 Ustalaş</button>
                        <span class="tag-badge tag-cefr focus-quiz-type-pill">${q.type === "WRITE_EN" ? "⌨️ Yaz" : (q.type === "EN_TO_TR" ? "🇬🇧➔🇹🇷" : "🇹🇷➔🇬🇧")}</span>
                    </div>

                    <div class="quiz-container-box ${isMC ? "quiz-mc-mode" : "quiz-write-mode"}" id="custom-quiz-box"></div>

                    ${!isMC ? `
                    <div class="form-actions" style="justify-content:flex-end;">
                        ${(isInfinite || qIdx < questions.length - 1)
                        ? `<button class="btn btn-primary" id="btn-custom-quiz-next" disabled>Sonraki Soru ➔</button>`
                        : `<button class="btn btn-accent" id="btn-custom-quiz-finish" disabled>🏁 Testi Bitir</button>`}
                    </div>` : ""}
                </div>
            `;

            document.getElementById("btn-back-vocab-test-setup").addEventListener("click", () => {
                this.renderVocabTestSetup();
            });

            document.getElementById("btn-custom-quiz-master")?.addEventListener("click", async () => {
                await window.dbManager.updateWordSRS(q.termObj.id, "mastered");
                this.showToast(`👑 "${q.termObj.term}" ustalaşıldı! Artık testlerde gösterilmeyecek.`);
                advanceStep();
            });

            this.mountVocabQuestionBox(document.getElementById("custom-quiz-box"), q, {
                onSuccess: async (firstTryOk = true, wasRevealed = false) => {
                    answered = true;
                    if (firstTryOk) correctTotal++;
                    if (!wasRevealed) {
                        await window.dbManager.recordQuizAttempt(q.termObj.id, q.testedMeaningIndex, true);
                        await window.dbManager.updateWordSRS(q.termObj.id, firstTryOk ? "srs_success" : "srs_fail");
                    }
                    const nextB = document.getElementById("btn-custom-quiz-next");
                    const finB = document.getElementById("btn-custom-quiz-finish");
                    if (nextB) nextB.disabled = false;
                    if (finB) finB.disabled = false;
                },
                onMistake: async () => {
                    await window.dbManager.recordQuizAttempt(q.termObj.id, q.testedMeaningIndex, false);
                    await window.dbManager.updateWordSRS(q.termObj.id, "srs_fail");
                },
                onAutoAdvance: () => advanceStep()
            });

            const nextBtn = document.getElementById("btn-custom-quiz-next");
            if (nextBtn) {
                nextBtn.addEventListener("click", () => {
                    if (!answered) return;
                    advanceStep();
                });
            }

            const finBtn = document.getElementById("btn-custom-quiz-finish");
            if (finBtn) {
                finBtn.addEventListener("click", () => {
                    if (!answered) return;
                    advanceStep();
                });
            }
        };

        renderQ();
    }

    // =========================================================================
    // 6.C TELAFFUZ PRATİĞİ (MİKROFON İLE KONUŞMA & DOĞRULUK KONTROLÜ)
    // =========================================================================
    computePronunciationSimilarity(spokenRaw, targetRaw) {
        const norm = (s) => (s || "")
            .toLowerCase()
            .replace(/[^a-z0-9'\s]/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        const a = norm(spokenRaw);
        const b = norm(targetRaw);
        if (!a || !b) return 0;
        if (a === b) return 100;

        const aWords = a.split(" ").filter(Boolean);
        const bWords = b.split(" ").filter(Boolean);

        // Tek kelimelik hedefte yalnızca tam kelime olarak geçiyorsa (ve kullanıcı max 2 kelime söylediyse) kabul et
        if (bWords.length === 1 && aWords.length <= 2 && aWords.includes(b)) {
            return 100;
        }

        // Kısa 1-3 harfli kelimelerde (in, at, on, run, cat vb.) yanlış kelimelerin geçmesini önlemek için tam eşleşme zorunlu
        if (b.length <= 3) {
            return 0;
        }

        // Levenshtein mesafesi ile tam metin benzerlik yüzdesi (alt-dize hilesi yok)
        const m = a.length;
        const n = b.length;
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            }
        }
        const maxLen = Math.max(m, n);
        return Math.max(0, Math.round((1 - dp[m][n] / maxLen) * 100));
    }

    async renderPronunciationSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("pronunciation-container");
        if (!container) return;

        const allVocab = await window.dbManager.getAll("vocabulary");
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        const hasMicSupport = Boolean(SpeechRec);

        const pronConfig = {
            poolMode: "learning", // 'learning' | 'all' | 'mistakes' | 'mastered'
            cefrModes: ["ALL"],
            wordCount: 15
        };

        const learningCount = allVocab.filter(v => v.status === "learning" || v.status === "review").length;
        const activeAllCount = allVocab.filter(v => v.status !== "mastered").length;
        const mistakeCount = allVocab.filter(v => (v.mistakeCount || 0) > 0 && v.status !== "mastered").length;
        const masteredCount = allVocab.filter(v => v.status === "mastered").length;

        const drawSetup = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">KONUŞMA & TELAFFUZ ATÖLYESİ</span>
                    <h2>🎙️ İngilizce Telaffuz Pratiği</h2>
                    <p class="text-muted">Ekranda verilen İngilizce kelimeyi mikrofonla sesli söyleyin; sistem telaffuzunuzu anlık analiz edip doğru olup olmadığını kontrol etsin.</p>

                    <div class="feedback-banner" style="background:${hasMicSupport ? "rgba(16,185,129,0.14)" : "rgba(239,68,68,0.16)"};color:${hasMicSupport ? "#34d399" : "#f87171"};">
                        ${hasMicSupport
                    ? "✅ Tarayıcınız İngilizce ses tanımayı (Speech Recognition) destekliyor. Mikrofon izni verip hemen başlayabilirsiniz."
                    : "⚠️ Bu tarayıcı Web Speech Recognition desteklemiyor. Chrome, Edge veya iPhone Safari üzerinden açarak kullanabilirsiniz."}
                    </div>

                    <div class="setup-section-block">
                        <h4>1. Hangi Kelimelerin Telaffuzunu Çalışmak İstersiniz?</h4>
                        <div class="setup-choice-grid" data-pgroup="poolMode">
                            <button type="button" class="setup-choice-tile ${pronConfig.poolMode === "learning" ? "active" : ""}" data-val="learning">
                                <strong><span>🌱 Öğreniliyor / Tekrar</span> <span class="tag-badge">${learningCount}</span></strong>
                                <small>Şu an çalıştığınız kelimelerin telaffuzunu pekiştirin</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${pronConfig.poolMode === "all" ? "active" : ""}" data-val="all">
                                <strong><span>🎲 Tüm Aktif Havuz</span> <span class="tag-badge">${activeAllCount}</span></strong>
                                <small>Havuzdaki tüm kelimelerden rastgele telaffuz pratiği</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${pronConfig.poolMode === "mistakes" ? "active" : ""}" data-val="mistakes">
                                <strong><span>⚠️ Hata Yapılanlar</span> <span class="tag-badge tag-status-review">${mistakeCount}</span></strong>
                                <small>Zorlandığınız kelimeleri yüksek sesle tekrar edin</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${pronConfig.poolMode === "mastered" ? "active" : ""}" data-val="mastered">
                                <strong><span>👑 Ustalaşılanlar</span> <span class="tag-badge tag-status-mastered">${masteredCount}</span></strong>
                                <small>Bildiğiniz kelimelerin aksan ve telaffuzunu tazeleyin</small>
                            </button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. Seviye Filtresi (CEFR)</h4>
                        <div class="scenario-pills" data-pgroup="cefrModes">
                            ${["ALL", "A1", "A2", "B1", "B2", "C1"].map(lvl => {
                        const isActive = pronConfig.cefrModes.includes(lvl);
                        return `<button type="button" class="scenario-pill ${isActive ? "active" : ""}" data-val="${lvl}">${lvl === "ALL" ? "🔀 Tüm Seviyeler" : (isActive ? `✓ ${lvl}` : lvl)}</button>`;
                    }).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Kelime Sayısı</h4>
                        <div class="scenario-pills" data-pgroup="wordCount">
                            <button type="button" class="scenario-pill ${pronConfig.wordCount === 10 ? "active" : ""}" data-val="10">10 Kelime</button>
                            <button type="button" class="scenario-pill ${pronConfig.wordCount === 15 ? "active" : ""}" data-val="15">15 Kelime</button>
                            <button type="button" class="scenario-pill ${pronConfig.wordCount === 25 ? "active" : ""}" data-val="25">25 Kelime</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.75rem;">
                        <button type="button" class="btn btn-primary" id="btn-start-pronunciation-session" ${!hasMicSupport ? "disabled" : ""}>
                            🎙️ Telaffuz Pratiğini Başlat ➔
                        </button>
                    </div>
                </div>
            `;

            container.querySelectorAll("[data-pgroup] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-pgroup]").getAttribute("data-pgroup");
                    let val = btn.getAttribute("data-val");
                    if (grp === "cefrModes") {
                        if (val === "ALL") {
                            pronConfig.cefrModes = ["ALL"];
                        } else {
                            let next = pronConfig.cefrModes.filter(x => x !== "ALL");
                            next = next.includes(val) ? next.filter(x => x !== val) : [...next, val];
                            pronConfig.cefrModes = next.length > 0 ? next : ["ALL"];
                        }
                    } else {
                        if (grp === "wordCount") val = parseInt(val, 10);
                        pronConfig[grp] = val;
                    }
                    drawSetup();
                });
            });

            document.getElementById("btn-start-pronunciation-session")?.addEventListener("click", () => {
                this.startPronunciationSession(pronConfig);
            });
        };

        drawSetup();
    }

    async startPronunciationSession(pronConfig) {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRec) {
            this.showToast("⚠️ Tarayıcınız mikrofonla ses tanımayı desteklemiyor.");
            return;
        }

        const container = document.getElementById("pronunciation-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

        let pool = [...allVocab];
        if (pronConfig.poolMode === "learning") {
            pool = pool.filter(v => v.status === "learning" || v.status === "review");
        } else if (pronConfig.poolMode === "mistakes") {
            pool = pool.filter(v => (v.mistakeCount || 0) > 0 && v.status !== "mastered");
        } else if (pronConfig.poolMode === "mastered") {
            pool = pool.filter(v => v.status === "mastered");
        } else {
            pool = pool.filter(v => v.status !== "mastered");
        }

        if (!pronConfig.cefrModes.includes("ALL")) {
            pool = pool.filter(v => pronConfig.cefrModes.includes(v.cefr));
        }

        if (pool.length === 0) {
            this.showToast("⚠️ Seçtiğiniz filtrede kelime bulunamadı. Lütfen başka bir havuz seçin.");
            return;
        }

        const items = shuffle(pool).slice(0, pronConfig.wordCount);
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(true);

        let idx = 0;
        let passedCount = 0;
        let isListening = false;
        let sessionEnded = false;
        let advancing = false;
        let ignoreUntil = 0;
        let lastProcessedResultIndex = -1;

        container.innerHTML = `
            <div class="glass-panel practice-setup-card focus-quiz-card">
                <div class="focus-quiz-topbar">
                    <button class="btn btn-secondary btn-sm focus-back-btn" id="btn-pron-exit">← Çık</button>
                    <div class="focus-quiz-progress-wrap">
                        <div class="quiz-progress-track">
                            <div class="quiz-progress-fill" id="pron-progress-fill" style="width:0%"></div>
                        </div>
                        <span class="focus-quiz-counter" id="pron-counter">1 / ${items.length}</span>
                    </div>
                    <span class="tag-badge tag-cefr" id="pron-cefr-badge">B1</span>
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-pron-skip">Geç ⏭️</button>
                </div>

                <div class="quiz-container-box pron-stage-box">
                    <small class="text-muted">Mikrofonu bir kez açın ve ekrandaki İngilizce kelimeyi <strong>sesli söyleyin</strong>:</small>
                    <div class="pron-target-word" id="pron-target-word"></div>
                    <p class="text-muted" id="pron-target-meaning" style="font-size:0.95rem;"></p>

                    <div class="pron-listen-row">
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-pron-listen-normal">🔊 Normal Dinle</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-pron-listen-slow">🐢 Yavaş Dinle (0.62x)</button>
                    </div>

                    <button type="button" class="mic-practice-btn" id="btn-pron-mic" title="Mikrofonu Başlat / Durdur (Space)">🎙️</button>
                    <div id="pron-mic-status" class="text-muted" style="font-size:0.84rem;margin-top:0.35rem;">Mikrofonu bir kez açın (veya Space) — tüm kelimeler boyunca açık kalır</div>

                    <div class="pron-heard-box" id="pron-heard-box">
                        <span class="text-muted">Mikrofon kapalı...</span>
                    </div>
                    <div id="pron-feedback-area" style="margin-top:0.85rem;"></div>
                </div>
            </div>
        `;

        const progressFill = document.getElementById("pron-progress-fill");
        const counterEl = document.getElementById("pron-counter");
        const cefrBadge = document.getElementById("pron-cefr-badge");
        const wordEl = document.getElementById("pron-target-word");
        const meaningEl = document.getElementById("pron-target-meaning");
        const micBtn = document.getElementById("btn-pron-mic");
        const statusEl = document.getElementById("pron-mic-status");
        const heardBox = document.getElementById("pron-heard-box");
        const fbArea = document.getElementById("pron-feedback-area");

        const updateWordUI = () => {
            const item = items[idx];
            const progressPct = Math.round(((idx + 1) / items.length) * 100);
            const meaningTr = item.meanings?.[0]?.tr || "";
            progressFill.style.width = `${progressPct}%`;
            counterEl.textContent = `${idx + 1} / ${items.length}`;
            cefrBadge.textContent = item.cefr || "B1";
            wordEl.textContent = item.term;
            meaningEl.innerHTML = `${meaningTr} <span style="opacity:0.7;">(${item.partOfSpeech || "word"})</span>`;
            fbArea.innerHTML = "";
            heardBox.innerHTML = isListening
                ? `<span style="color:var(--accent-info);">🎤 Dinleniyor — "${item.term}" kelimesini söyleyin...</span>`
                : `<span class="text-muted">Mikrofona dokunun ve kelimeyi söyleyin...</span>`;
        };

        const advance = async () => {
            if (advancing || sessionEnded) return;
            advancing = true;
            if (this._quizAutoAdvanceTimer) {
                clearTimeout(this._quizAutoAdvanceTimer);
                this._quizAutoAdvanceTimer = null;
            }
            if (idx < items.length - 1) {
                idx++;
                ignoreUntil = Date.now() + 450;
                advancing = false;
                updateWordUI();
            } else {
                sessionEnded = true;
                this.clearActiveQuizListeners();
                await window.dbManager.logDailyActivity(30, 0, null, { pronunciationDelta: passedCount });
                await this.updateHUD();
                this.launchConfetti();
                this.showToast(`🎉 Telaffuz pratiği bitti! (${passedCount}/${items.length} doğru telaffuz • +30 XP)`);
                this.renderPronunciationSetup();
            }
        };

        const startContinuousMic = () => {
            if (sessionEnded) return;
            if (isListening) {
                this.stopActiveRecognition();
                isListening = false;
                micBtn.classList.remove("listening");
                statusEl.textContent = "Mikrofon durduruldu. Devam etmek için dokunun.";
                heardBox.innerHTML = `<span class="text-muted">Mikrofon kapalı...</span>`;
                return;
            }

            if ("speechSynthesis" in window) window.speechSynthesis.cancel();
            this.stopActiveRecognition();

            const rec = new SpeechRec();
            rec.lang = "en-US";
            rec.interimResults = true;
            rec.maxAlternatives = 5;
            rec.continuous = true;
            this._activeRecognition = rec;
            lastProcessedResultIndex = -1;

            isListening = true;
            micBtn.classList.add("listening");
            statusEl.textContent = "🔴 Mikrofon açık — kelimeleri sırayla söyleyebilirsiniz (Durdurmak için tekrar dokunun)";
            heardBox.innerHTML = `<span style="color:var(--accent-info);">🎤 Sizi dinliyorum...</span>`;
            fbArea.innerHTML = "";

            rec.onresult = (event) => {
                if (sessionEnded || advancing || Date.now() < ignoreUntil) return;
                const item = items[idx];
                if (!item) return;

                const rIdx = event.results.length - 1;
                if (rIdx <= lastProcessedResultIndex) return;
                const last = event.results[rIdx];

                const alternatives = [];
                for (let i = 0; i < last.length; i++) {
                    alternatives.push(last[i].transcript.trim());
                }
                const primaryTranscript = alternatives[0] || "";
                if (!primaryTranscript) return;

                heardBox.innerHTML = `🗣️ Duyulan: <strong>"${primaryTranscript}"</strong>`;

                // Yalnızca kesinleşmiş (isFinal) konuşmayı değerlendir ki yarım/yanlış tahminler geçmesin
                if (!last.isFinal) return;
                lastProcessedResultIndex = rIdx;

                let bestScore = 0;
                let bestText = primaryTranscript;
                for (const alt of alternatives) {
                    const sc = this.computePronunciationSimilarity(alt, item.term);
                    if (sc > bestScore) {
                        bestScore = sc;
                        bestText = alt;
                    }
                }

                if (bestScore >= 88) {
                    passedCount++;
                    ignoreUntil = Date.now() + 950;
                    fbArea.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(16,185,129,0.2);color:#34d399;">
                            ✅ <strong>Harika Telaffuz! (%${bestScore})</strong> — "${bestText}" doğru algılandı! Sonraki kelimeye geçiliyor...
                        </div>`;
                    this._quizAutoAdvanceTimer = setTimeout(() => advance(), 850);
                } else if (bestScore >= 65) {
                    fbArea.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(245,158,11,0.2);color:#fbbf24;">
                            🟡 <strong>Çok Yaklaştın! (%${bestScore})</strong> — Duyulan: <code>${bestText}</code> • Hedef: <code>${item.term}</code><br>
                            <small>Tekrar söyleyebilir veya istersen "Geç" butonuna basabilirsin.</small>
                        </div>`;
                } else {
                    fbArea.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(239,68,68,0.2);color:#f87171;">
                            ❌ <strong>Eşleşmedi (%${bestScore})</strong> — Duyulan: <code>${bestText}</code> • Hedef: <code>${item.term}</code><br>
                            <small>Tekrar söyleyin veya isterseniz 🐢 Yavaş Dinle ile telaffuzunu kontrol edin.</small>
                        </div>`;
                }
            };

            rec.onerror = (ev) => {
                if (ev.error === "no-speech" || ev.error === "aborted") return;
                isListening = false;
                micBtn.classList.remove("listening");
                const errMsg = ev.error === "not-allowed"
                    ? "❌ Mikrofon izni reddedildi. Tarayıcı adres çubuğundaki kilit/mikrofon simgesinden izin verin."
                    : `❌ Mikrofon hatası: ${ev.error}`;
                statusEl.textContent = "Mikrofon durdu. Tekrar açmak için dokunun.";
                fbArea.innerHTML = `<div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">${errMsg}</div>`;
            };

            rec.onend = () => {
                if (sessionEnded) return;
                // Tarayıcı uzun sessizlikte otomatik durdurursa, sadece HTTPS/localhost üzerinde sessizce açık tut
                if (isListening && (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
                    try {
                        lastProcessedResultIndex = -1;
                        rec.start();
                        return;
                    } catch (_) { }
                }
                isListening = false;
                micBtn.classList.remove("listening");
                statusEl.textContent = "Mikrofon beklemede. Devam etmek için dokunun.";
            };

            try {
                rec.start();
            } catch (e) {
                isListening = false;
                micBtn.classList.remove("listening");
                this.showToast("❌ Mikrofon başlatılamadı: " + e.message);
            }
        };

        document.getElementById("btn-pron-exit").addEventListener("click", () => {
            sessionEnded = true;
            this.renderPronunciationSetup();
        });
        document.getElementById("btn-pron-skip").addEventListener("click", () => {
            advance();
        });
        document.getElementById("btn-pron-listen-normal").addEventListener("click", () => {
            ignoreUntil = Date.now() + 1400;
            this.speakEnglish(items[idx].term, { force: true, delayMs: 100, rate: 0.88 });
        });
        document.getElementById("btn-pron-listen-slow").addEventListener("click", () => {
            ignoreUntil = Date.now() + 1600;
            this.speakEnglish(items[idx].term, { force: true, delayMs: 100, rate: 0.62 });
        });
        micBtn.addEventListener("click", startContinuousMic);

        this._activeQuizKeyHandler = (e) => {
            if (e.code === "Space" && !e.repeat && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
                e.preventDefault();
                startContinuousMic();
            }
        };
        document.addEventListener("keydown", this._activeQuizKeyHandler);

        updateWordUI();
    }

    // =========================================================================
    // 6.D İNGİLİZCE GRAMER KONU ANLATIMI & ÖRNEK CÜMLELER
    // =========================================================================
    getGrammarGuideCatalog() {
        return [
            {
                id: "Simple Present (Geniş Zaman)",
                title: "Simple Present (Geniş Zaman)",
                cefr: "A1",
                desc: "Her gün yaptığımız alışkanlıkları, rutinleri ve genel doğruları anlatırken kullanılır.",
                formula: "I / You / We / They + V1  |  He / She / It + V1 + s/es",
                tip: "He, She, It öznelerinde fiile -s/-es gelir. Olumsuzda don't / doesn't kullanılır ve fiil yalın kalır.",
                examples: [
                    { en: "I drink coffee every morning.", tr: "Her sabah kahve içerim." },
                    { en: "She works at a hospital.", tr: "O bir hastanede çalışır." },
                    { en: "Do you speak English?", tr: "İngilizce konuşuyor musun?" }
                ]
            },
            {
                id: "Present Continuous (Şimdiki Zaman)",
                title: "Present Continuous (Şimdiki Zaman)",
                cefr: "A1",
                desc: "Tam şu anda gerçekleşen olayları veya yakın gelecekteki kesin planları anlatmak için kullanılır.",
                formula: "Subject + am / is / are + V-ing",
                tip: "now, right now, at the moment gibi zaman ifadeleriyle çok sık kullanılır.",
                examples: [
                    { en: "I am studying English right now.", tr: "Şu anda İngilizce çalışıyorum." },
                    { en: "They are watching a movie.", tr: "Onlar bir film izliyorlar." },
                    { en: "Are you coming with us tonight?", tr: "Bu akşam bizimle geliyor musun?" }
                ]
            },
            {
                id: "Simple Past (Geçmiş Zaman)",
                title: "Simple Past (Geçmiş Zaman)",
                cefr: "A1",
                desc: "Geçmişte belirli bir zamanda başlayıp bitmiş olayları anlatır.",
                formula: "Subject + V2 (düzenli fiilde -ed)  |  Olumsuz: didn't + V1",
                tip: "Olumsuz (didn't) ve soru (Did...?) cümlelerinde fiil 1. haline (yalın) döner!",
                examples: [
                    { en: "I visited my family yesterday.", tr: "Dün ailemi ziyaret ettim." },
                    { en: "We went to Ankara last week.", tr: "Geçen hafta Ankara'ya gittik." },
                    { en: "Did you finish your homework?", tr: "Ödevini bitirdin mi?" }
                ]
            },
            {
                id: "Past Continuous (Şimdiki Zamanın Hikayesi)",
                title: "Past Continuous (was / were + V-ing)",
                cefr: "A2",
                desc: "Geçmişte belirli bir anda devam etmekte olan eylemleri anlatır (yapıyordum).",
                formula: "Subject + was / were + V-ing",
                tip: "Genellikle 'when' (olduğunda) ve 'while' (iken) bağlaçlarıyla Simple Past ile birlikte kullanılır.",
                examples: [
                    { en: "I was reading a book when you called.", tr: "Sen aradığında ben kitap okuyordum." },
                    { en: "While it was raining, we stayed home.", tr: "Yağmur yağarken evde kaldık." },
                    { en: "They were talking about the project.", tr: "Proje hakkında konuşuyorlardı." }
                ]
            },
            {
                id: "Future Tense (will / be going to)",
                title: "Future Tense (will / going to)",
                cefr: "A2",
                desc: "Gelecek zaman. Anlık karar ve tahminlerde 'will', önceden planlanmış niyetlerde 'be going to' kullanılır.",
                formula: "Subject + will + V1  |  Subject + am/is/are + going to + V1",
                tip: "Konuşma anında karar veriyorsan 'I will help you', zaten biletini aldıysan 'I am going to travel' de.",
                examples: [
                    { en: "I will call you tomorrow.", tr: "Seni yarın arayacağım." },
                    { en: "She is going to start a new job next Monday.", tr: "Gelecek Pazartesi yeni bir işe başlayacak." },
                    { en: "It looks cloudy; it is going to rain.", tr: "Hava bulutlu görünüyor; yağmur yağacak." }
                ]
            },
            {
                id: "Present Perfect (have/has + V3)",
                title: "Present Perfect (have / has + V3)",
                cefr: "B1",
                desc: "Geçmişte olup etkisi bugün süren olayları, hayat deneyimlerini veya az önce biten işleri anlatır.",
                formula: "Subject + have / has + V3 (Past Participle)",
                tip: "Kesin bir geçmiş zaman (yesterday, in 2020) varsa Present Perfect değil, Simple Past kullanılır.",
                examples: [
                    { en: "I have visited London twice.", tr: "Londra'yı iki kez ziyaret ettim." },
                    { en: "She has just finished her report.", tr: "Raporunu az önce bitirdi." },
                    { en: "Have you ever tried sushi?", tr: "Hiç suşi denedin mi?" }
                ]
            },
            {
                id: "Past Perfect (had + V3)",
                title: "Past Perfect (had + V3)",
                cefr: "B1",
                desc: "Geçmişteki iki olaydan DAHA ÖNCE gerçekleşmiş olanı vurgular (-mıştı).",
                formula: "Subject + had + V3",
                tip: "Geçmişin geçmişi: 'Before I arrived, the train had already left.'",
                examples: [
                    { en: "When I arrived, the meeting had already started.", tr: "Ben vardığımda toplantı çoktan başlamıştı." },
                    { en: "She had studied English before she moved abroad.", tr: "Yurt dışına taşınmadan önce İngilizce çalışmıştı." },
                    { en: "I realized I had forgotten my keys.", tr: "Anahtarlarımı unuttuğumu fark ettim." }
                ]
            },
            {
                id: "Modals (can, could, must, should, might)",
                title: "Modals (can, must, should, might)",
                cefr: "A2",
                desc: "Yetenek (can), tavsiye (should), zorunluluk (must/have to) ve olasılık (may/might) bildirir.",
                formula: "Subject + Modal + V1 (her zaman yalın fiil)",
                tip: "Modal fiillerden sonra asla 'to' veya '-s/-ed' gelmez (should go, must work).",
                examples: [
                    { en: "You should practice a little every day.", tr: "Her gün biraz pratik yapmalısın." },
                    { en: "We must finish this task before Friday.", tr: "Bu görevi Cumadan önce bitirmeliyiz." },
                    { en: "It might rain later today.", tr: "Bugün daha sonra yağmur yağabilir." }
                ]
            },
            {
                id: "Conditionals (If Clauses - Type 0, 1, 2, 3)",
                title: "Conditionals (If Clauses)",
                cefr: "B1",
                desc: "Şart / koşul cümleleri: Type 1 (gerçek olasılık), Type 2 (hayali/şu an gerçek olmayan), Type 3 (geçmiş pişmanlık).",
                formula: "Type 1: If + Present, will + V1  |  Type 2: If + V2, would + V1",
                tip: "'If' bulunan yan cümlede genellikle 'will' kullanılmaz ('If it rains, we will stay' doğrudur).",
                examples: [
                    { en: "If you study regularly, you will improve fast.", tr: "Düzenli çalışırsan hızlı gelişirsin." },
                    { en: "If I had more time, I would learn Spanish too.", tr: "Daha fazla zamanım olsaydı İspanyolca da öğrenirdim." },
                    { en: "If we had left earlier, we wouldn't have missed the bus.", tr: "Daha erken çıksaydık otobüsü kaçırmazdık." }
                ]
            },
            {
                id: "Passive Voice (Edilgen Çatı)",
                title: "Passive Voice (Edilgen Çatı)",
                cefr: "B1",
                desc: "İşi yapan kişiden çok, yapılan işin kendisi önemli olduğunda kullanılır (yapılır, yapıldı, yapılacak).",
                formula: "Object + be (am/is/are/was/were/will be) + V3",
                tip: "İşi yapanı belirtmek istersen cümlenin sonuna 'by ...' ekleyebilirsin.",
                examples: [
                    { en: "English is spoken all over the world.", tr: "İngilizce tüm dünyada konuşulur." },
                    { en: "This bridge was built in 1973.", tr: "Bu köprü 1973 yılında inşa edildi." },
                    { en: "The results will be announced tomorrow.", tr: "Sonuçlar yarın açıklanacak." }
                ]
            },
            {
                id: "Comparatives & Superlatives (Karşılaştırma)",
                title: "Comparatives & Superlatives",
                cefr: "A2",
                desc: "İki şeyi karşılaştırırken (-er / more ... than), bir grubun en üstününü belirtirken (the -est / the most) kullanılır.",
                formula: "Kısa sıfat: faster than / the fastest  |  Uzun sıfat: more useful than / the most useful",
                tip: "Düzensizlere dikkat: good ➔ better ➔ the best | bad ➔ worse ➔ the worst.",
                examples: [
                    { en: "This app is easier than I expected.", tr: "Bu uygulama beklediğimden daha kolay." },
                    { en: "Learning in context is more effective than memorizing.", tr: "Bağlam içinde öğrenmek ezberlemekten daha etkilidir." },
                    { en: "This is the best coffee in town.", tr: "Bu şehirdeki en iyi kahve." }
                ]
            },
            {
                id: "Prepositions (in, on, at, for, since, by)",
                title: "Prepositions (in / on / at / for / since)",
                cefr: "A2",
                desc: "Zaman ve yer bildiren edatlar. Büyükten küçüğe: in (yıl/ay/şehir) ➔ on (gün/yüzey) ➔ at (saat/nokta).",
                formula: "in 2026 / in June  |  on Monday / on the table  |  at 8:00 / at home",
                tip: "Süre miktarı için 'for' (for two hours), başlangıç noktası için 'since' (since Monday) kullanılır.",
                examples: [
                    { en: "I wake up at seven on weekdays.", tr: "Hafta içi günlerde saat yedide uyanırım." },
                    { en: "She has lived in Izmir for five years.", tr: "Beş yıldır İzmir'de yaşıyor." },
                    { en: "We have been friends since 2019.", tr: "2019'dan beri arkadaşız." }
                ]
            },
            {
                id: "Gerunds & Infinitives (doing / to do)",
                title: "Gerunds & Infinitives (V-ing / to V)",
                cefr: "B1",
                desc: "Bazı fiillerden sonra V-ing (enjoy, avoid, finish, suggest), bazılarından sonra to + V1 (decide, want, plan, hope) gelir.",
                formula: "enjoy + V-ing  |  decide + to + V1  |  Preposition + V-ing",
                tip: "Edatlardan (in, on, at, without, before, after) sonra fiil HER ZAMAN -ing alır (without stopping).",
                examples: [
                    { en: "I enjoy listening to English podcasts.", tr: "İngilizce podcast dinlemekten keyif alırım." },
                    { en: "They decided to move to a quieter city.", tr: "Daha sakin bir şehre taşınmaya karar verdiler." },
                    { en: "Thank you for helping me today.", tr: "Bugün bana yardım ettiğin için teşekkürler." }
                ]
            },
            {
                id: "Relative Clauses (who, which, that, where)",
                title: "Relative Clauses (who / which / that)",
                cefr: "B1",
                desc: "Bir ismi niteleyen sıfat cümlecikleri kurar: insanlar için 'who', nesneler için 'which', yerler için 'where'.",
                formula: "the person who...  |  the book which/that...  |  the city where...",
                tip: "Günlük konuşmada 'that' hem insanlar hem nesneler için yaygın biçimde kullanılır.",
                examples: [
                    { en: "The teacher who helped me was very patient.", tr: "Bana yardım eden öğretmen çok sabırlıydı." },
                    { en: "This is the book that I recommended to you.", tr: "Sana tavsiye ettiğim kitap bu." },
                    { en: "That is the cafe where we first met.", tr: "İlk tanıştığımız kafe orası." }
                ]
            },
            {
                id: "Reported Speech (Dolaylı Anlatım)",
                title: "Reported Speech (Dolaylı Anlatım)",
                cefr: "B2",
                desc: "Bir başkasının söylediği sözü tırnak kullanmadan aktarmaya yarar (dedi ki...).",
                formula: "He said (that) + zaman bir derece geçmişe kayar  |  She told me (that)...",
                tip: "'said' tek başına kullanılır (He said he was tired), 'told' arkasından mutlaka kişi ister (He told ME...).",
                examples: [
                    { en: "She said that she was working on a new project.", tr: "Yeni bir proje üzerinde çalıştığını söyledi." },
                    { en: "He told me he would call later.", tr: "Bana daha sonra arayacağını söyledi." },
                    { en: "They asked if I could join the meeting.", tr: "Toplantıya katılıp katılamayacağımı sordular." }
                ]
            }
        ];
    }

    async renderGrammarGuide(selectedId = null) {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("grammar-guide-container");
        if (!container) return;

        const catalog = this.getGrammarGuideCatalog();
        const profile = await window.dbManager.get("settings", "profile");
        let activeId = selectedId || this._lastGrammarId || catalog[0].id;
        if (!catalog.some(c => c.id === activeId)) activeId = catalog[0].id;
        this._lastGrammarId = activeId;

        const draw = () => {
            const topic = catalog.find(c => c.id === activeId) || catalog[0];
            container.innerHTML = `
                <div class="grammar-layout">
                    <div class="glass-panel" style="padding:1rem;">
                        <h3 style="margin-bottom:0.75rem;">📐 Gramer Konuları (${catalog.length})</h3>
                        <div class="grammar-topic-list">
                            ${catalog.map(c => `
                                <button type="button" class="grammar-topic-btn ${c.id === activeId ? "active" : ""}" data-gid="${c.id}">
                                    <span>${c.title}</span>
                                    <span class="tag-badge tag-cefr">${c.cefr}</span>
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="glass-panel">
                        <div class="panel-header" style="margin-bottom:0.75rem;">
                            <div>
                                <span class="tag-badge tag-cefr">${topic.cefr} Seviyesi</span>
                                <h2 style="margin-top:0.35rem;">${topic.title}</h2>
                            </div>
                            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                                <button type="button" class="btn btn-accent btn-sm" id="btn-grammar-ai-deep">✨ AI ile Yeni Örnekler Üret</button>
                                <button type="button" class="btn btn-primary btn-sm" id="btn-grammar-go-practice">✍️ Bu Konuda Cümle Pratiği ➔</button>
                            </div>
                        </div>

                        <p style="font-size:0.98rem;line-height:1.65;">${topic.desc}</p>
                        <div class="grammar-formula-box">📐 Yapı: ${topic.formula}</div>
                        <div class="feedback-banner" style="background:rgba(245,158,11,0.14);color:#fbbf24;margin-top:0.4rem;">
                            💡 <strong>İpucu:</strong> ${topic.tip}
                        </div>

                        <h4 style="margin-top:1.2rem;margin-bottom:0.65rem;">🗣️ Örnek Cümleler</h4>
                        <div style="display:flex;flex-direction:column;gap:0.6rem;">
                            ${topic.examples.map((ex, i) => `
                                <div class="grammar-example-card">
                                    <div>
                                        <div style="font-weight:700;font-size:0.98rem;color:var(--accent-primary);">${ex.en}</div>
                                        <div class="text-muted" style="font-size:0.88rem;margin-top:0.2rem;">${ex.tr}</div>
                                    </div>
                                    <button type="button" class="icon-btn btn-grammar-speak" data-en="${ex.en.replace(/"/g, "&quot;")}" title="İngilizce Dinle">🔊</button>
                                </div>
                            `).join("")}
                        </div>

                        <div id="grammar-ai-deep-box" style="margin-top:1.25rem;"></div>
                    </div>
                </div>
            `;

            container.querySelectorAll(".grammar-topic-btn").forEach(btn => {
                btn.addEventListener("click", () => {
                    activeId = btn.getAttribute("data-gid");
                    this._lastGrammarId = activeId;
                    draw();
                });
            });

            container.querySelectorAll(".btn-grammar-speak").forEach(btn => {
                btn.addEventListener("click", () => {
                    this.speakEnglish(btn.getAttribute("data-en"), { force: true, delayMs: 80 });
                });
            });

            document.getElementById("btn-grammar-go-practice")?.addEventListener("click", async () => {
                const prefs = await window.dbManager.getProfilePrefs();
                const sp = prefs.sentencePracticeConfig || {};
                await window.dbManager.saveProfilePrefs({
                    sentencePracticeConfig: { ...sp, grammarTopic: topic.id }
                });
                document.querySelector('.tab-btn[data-tab="sentence-practice-view"]')?.click();
                this.showToast(`📐 Cümle Pratiği "${topic.title}" konusuna ayarlandı!`);
            });

            document.getElementById("btn-grammar-ai-deep")?.addEventListener("click", async () => {
                const btn = document.getElementById("btn-grammar-ai-deep");
                const box = document.getElementById("grammar-ai-deep-box");
                btn.disabled = true;
                btn.textContent = "⏳ AI Örnekler Hazırlıyor...";
                box.innerHTML = `<div class="feedback-banner" style="background:var(--bg-elevated);">⏳ Yapay zeka <strong>${topic.title}</strong> için yeni örnekler ve sık hatalar üretiyor...</div>`;
                try {
                    const res = await window.geminiService.generateGrammarDeepDive(topic.title, profile?.cefrLevel || topic.cefr);
                    box.innerHTML = `
                        <div class="backup-card" style="width:100%;">
                            <h4>🤖 AI Derinleştirilmiş Anlatım &amp; Ek Örnekler</h4>
                            <p class="text-muted">${res.summary || ""}</p>
                            <div style="display:flex;flex-direction:column;gap:0.55rem;width:100%;margin-top:0.5rem;">
                                ${(res.examples || []).map(ex => `
                                    <div class="grammar-example-card">
                                        <div>
                                            <div style="font-weight:700;color:var(--accent-primary);">${ex.en}</div>
                                            <div class="text-muted" style="font-size:0.86rem;">${ex.tr} ${ex.note ? `• <em>(${ex.note})</em>` : ""}</div>
                                        </div>
                                        <button type="button" class="icon-btn btn-grammar-ai-speak" data-en="${(ex.en || "").replace(/"/g, "&quot;")}">🔊</button>
                                    </div>
                                `).join("")}
                            </div>
                            ${(res.commonMistakes || []).length > 0 ? `
                                <h4 style="margin-top:0.85rem;">⚠️ Sık Yapılan Hatalar</h4>
                                <div style="display:flex;flex-direction:column;gap:0.45rem;width:100%;">
                                    ${res.commonMistakes.map(cm => `
                                        <div class="paragraph-note-item">
                                            <div><span class="txt-err">✗ ${cm.wrong}</span> ➔ <span class="txt-ok">✓ ${cm.right}</span></div>
                                            <small class="text-muted">${cm.why || ""}</small>
                                        </div>
                                    `).join("")}
                                </div>
                            ` : ""}
                        </div>
                    `;
                    box.querySelectorAll(".btn-grammar-ai-speak").forEach(b => {
                        b.addEventListener("click", () => this.speakEnglish(b.getAttribute("data-en"), { force: true, delayMs: 80 }));
                    });
                } catch (err) {
                    box.innerHTML = `<div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">❌ ${err.message}</div>`;
                } finally {
                    btn.disabled = false;
                    btn.textContent = "✨ AI ile Yeni Örnekler Üret";
                }
            });
        };

        draw();
    }

    // =========================================================================
    // 6.E PARAGRAF YAZMA & ÇEVİRİ PRATİĞİ
    // =========================================================================
    async renderParagraphPracticeSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("paragraph-practice-container");
        if (!container) return;

        const profile = await window.dbManager.get("settings", "profile");
        const cfg = {
            cefrLevel: profile?.cefrLevel || "B1",
            topic: "Günlük Hayat",
            lengthMode: "short", // 'short' | 'medium' | 'long'
            wordSource: "learning" // 'learning' | 'random'
        };

        const draw = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">YAZMA &amp; ÇEVİRİ ATÖLYESİ</span>
                    <h2>📝 Paragraf Yazma &amp; Çeviri Pratiği</h2>
                    <p class="text-muted">Yapay zeka seçtiğiniz seviye ve konuda akıcı bir Türkçe paragraf üretir; siz tamamını İngilizceye çevirirsiniz, AI cümle cümle kontrol eder.</p>

                    <div class="setup-section-block">
                        <h4>1. İngilizce Seviyesi (CEFR)</h4>
                        <div class="scenario-pills" data-paragrp="cefrLevel">
                            ${["A1", "A2", "B1", "B2", "C1"].map(l => `
                                <button type="button" class="scenario-pill ${cfg.cefrLevel === l ? "active" : ""}" data-val="${l}">${l}</button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. Konu / Senaryo</h4>
                        <div class="scenario-pills" data-paragrp="topic">
                            {TOPICS_PLACEHOLDER}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Paragraf Uzunluğu</h4>
                        <div class="scenario-pills" data-paragrp="lengthMode">
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "short" ? "active" : ""}" data-val="short">🐣 Kısa (3–4 Cümle)</button>
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "medium" ? "active" : ""}" data-val="medium">🌱 Orta (4–5 Cümle)</button>
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "long" ? "active" : ""}" data-val="long">🌳 Uzun (6–7 Cümle)</button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>4. Kelime Havuzu Entegrasyonu</h4>
                        <div class="scenario-pills" data-paragrp="wordSource">
                            <button type="button" class="scenario-pill ${cfg.wordSource === "learning" ? "active" : ""}" data-val="learning">🌱 Öğreniliyor Kelimelerimi Kat</button>
                            <button type="button" class="scenario-pill ${cfg.wordSource === "random" ? "active" : ""}" data-val="random">🎲 Genel Seviye Kelimeleri</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.5rem;">
                        <button type="button" class="btn btn-primary" id="btn-launch-paragraph-practice">📝 Türkçe Paragraf Üret ve Başla ➔</button>
                    </div>
                </div>
            `.replace("{TOPICS_PLACEHOLDER}", [
                "Günlük Hayat", "İş & Kariyer", "Seyahat & Kültür", "Teknoloji & Yapay Zeka", "Kısa Anı / Hikaye", "Sağlık & Spor"
            ].map(tp => `<button type="button" class="scenario-pill ${cfg.topic === tp ? "active" : ""}" data-val="${tp}">${tp}</button>`).join(""));

            container.querySelectorAll("[data-paragrp] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-paragrp]").getAttribute("data-paragrp");
                    cfg[grp] = btn.getAttribute("data-val");
                    draw();
                });
            });

            document.getElementById("btn-launch-paragraph-practice")?.addEventListener("click", () => {
                this.startParagraphPracticeSession(cfg);
            });
        };

        draw();
    }

    async startParagraphPracticeSession(cfg) {
        const container = document.getElementById("paragraph-practice-container");
        this.setMobileFocusMode(true);
        const allVocab = await window.dbManager.getAll("vocabulary");
        const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
        const targetWords = cfg.wordSource === "learning"
            ? shuffle(allVocab.filter(v => v.status === "learning" || v.status === "review")).slice(0, 5)
            : shuffle(allVocab.filter(v => v.cefr === cfg.cefrLevel)).slice(0, 5);

        container.innerHTML = `<div class="glass-panel practice-setup-card" style="text-align:center;padding:2.5rem;">⏳ Yapay zeka <strong>${cfg.cefrLevel}</strong> seviyesinde, <strong>${cfg.topic}</strong> konusunda Türkçe paragraf hazırlıyor...</div>`;

        const para = await window.geminiService.generateTurkishParagraph(cfg.topic, cfg.cefrLevel, cfg.lengthMode, targetWords);

        container.innerHTML = `
            <div class="glass-panel practice-setup-card">
                <div class="focus-quiz-topbar">
                    <button type="button" class="btn btn-secondary btn-sm focus-back-btn" id="btn-para-back">← Ayarlar</button>
                    <span class="tag-badge tag-cefr">${cfg.cefrLevel} • ${cfg.topic}</span>
                    <button type="button" class="btn btn-secondary btn-sm" id="btn-para-regenerate">🔄 Yeni Paragraf</button>
                </div>

                <h3 style="margin-top:0.5rem;">📝 ${para.title || "Türkçe Paragraf"}</h3>
                <div class="paragraph-tr-box">${para.turkishParagraph}</div>

                ${(para.keyHints || []).length > 0 ? `
                    <div class="hints-toolbar" style="margin-top:0.5rem;">
                        <button type="button" class="hint-chip-btn" id="btn-para-toggle-hints">💡 Anahtar Kelime İpuçlarını Göster</button>
                    </div>
                    <div id="para-hints-box" class="hint-reveal-box" style="display:none;">
                        ${para.keyHints.map(h => `<span class="tag-badge" style="margin:0.15rem;">${h}</span>`).join(" ")}
                    </div>
                ` : ""}

                <div class="form-group">
                    <label for="para-user-english">İngilizce Çeviriniz:</label>
                    <textarea id="para-user-english" class="form-textarea" rows="6" placeholder="Yukarıdaki Türkçe paragrafı İngilizce olarak buraya yazın..."></textarea>
                </div>

                <div class="form-actions" style="justify-content:flex-end;">
                    <button type="button" class="btn btn-primary" id="btn-para-evaluate">🚀 Paragrafı AI ile Kontrol Et</button>
                </div>

                <div id="para-eval-result" style="margin-top:1rem;"></div>
            </div>
        `;

        document.getElementById("btn-para-back")?.addEventListener("click", () => this.renderParagraphPracticeSetup());
        document.getElementById("btn-para-regenerate")?.addEventListener("click", () => this.startParagraphPracticeSession(cfg));
        document.getElementById("btn-para-toggle-hints")?.addEventListener("click", () => {
            const hb = document.getElementById("para-hints-box");
            if (hb) hb.style.display = hb.style.display === "none" ? "block" : "none";
        });

        document.getElementById("btn-para-evaluate")?.addEventListener("click", async () => {
            const userText = (document.getElementById("para-user-english")?.value || "").trim();
            if (userText.length < 10) {
                this.showToast("⚠️ Lütfen önce paragrafın İngilizce çevirisini yazın.");
                return;
            }
            const btn = document.getElementById("btn-para-evaluate");
            const resBox = document.getElementById("para-eval-result");
            btn.disabled = true;
            btn.textContent = "⏳ AI Paragrafı İnceliyor...";
            resBox.innerHTML = `<div class="feedback-banner" style="background:var(--bg-elevated);">⏳ Yapay zeka paragrafınızı cümle cümle kontrol ediyor...</div>`;

            try {
                const ev = await window.geminiService.evaluateParagraphTranslation(
                    para.turkishParagraph,
                    userText,
                    cfg.cefrLevel,
                    para.referenceEnglish
                );
                const passed = ev.score >= 70;
                if (passed) {
                    await window.dbManager.logDailyActivity(45, 3, ev.score, { paragraphsDelta: 1 });
                    await this.updateHUD();
                }
                resBox.innerHTML = `
                    <div class="feedback-banner" style="background:${passed ? "rgba(16,185,129,0.18)" : "rgba(245,158,11,0.18)"};color:${passed ? "#34d399" : "#fbbf24"};">
                        <strong>${passed ? "✅ Harika İş!" : "💪 Güzel Deneme!"} Puan: ${ev.score}/100</strong>${passed ? " (+45 XP)" : ""}
                        <p style="margin-top:0.35rem;color:var(--text-primary);font-weight:500;">${ev.overallFeedback || ""}</p>
                    </div>

                    ${(ev.sentenceNotes || []).length > 0 ? `
                        <h4 style="margin-top:1rem;margin-bottom:0.5rem;">🔍 Cümle Bazlı Düzeltme &amp; İyileştirmeler</h4>
                        <div style="display:flex;flex-direction:column;gap:0.55rem;">
                            ${ev.sentenceNotes.map(n => `
                                <div class="paragraph-note-item">
                                    <div><span class="txt-err">Senin:</span> ${n.userPart || ""}</div>
                                    <div style="margin-top:0.2rem;"><span class="txt-ok">Daha Doğal:</span> <strong>${n.betterPart || ""}</strong></div>
                                    ${n.reason ? `<small class="text-muted">${n.reason}</small>` : ""}
                                </div>
                            `).join("")}
                        </div>
                    ` : ""}

                    <div class="backup-card" style="margin-top:1rem;width:100%;">
                        <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:0.5rem;">
                            <h4>🌟 İdeal İngilizce Versiyon (${cfg.cefrLevel})</h4>
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-para-speak-ideal">🔊 Paragrafı Dinle</button>
                        </div>
                        <p style="line-height:1.7;margin-top:0.4rem;">${ev.idealParagraph || para.referenceEnglish}</p>
                    </div>
                `;
                document.getElementById("btn-para-speak-ideal")?.addEventListener("click", () => {
                    this.speakEnglish(ev.idealParagraph || para.referenceEnglish, { force: true, delayMs: 80 });
                });
            } catch (err) {
                resBox.innerHTML = `<div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">❌ ${err.message}</div>`;
            } finally {
                btn.disabled = false;
                btn.textContent = "🚀 Paragrafı AI ile Kontrol Et";
            }
        });
    }

    // =========================================================================
    // 6.F İNTERAKTİF İNGİLİZCE HİKAYE OKUMA (SOL TIK KELİME / SAĞ TIK CÜMLE)
    // =========================================================================
    async renderStoryReaderSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("story-reader-container");
        if (!container) return;

        const profile = await window.dbManager.get("settings", "profile");
        const cfg = {
            cefrLevel: profile?.cefrLevel || "B1",
            topic: "Günlük Hayat",
            lengthMode: "medium", // 'short' | 'medium' | 'long'
            useLearningWords: true
        };

        const draw = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">İNTERAKTİF OKUMA ATÖLYESİ</span>
                    <h2>📖 İngilizce Hikaye Okuma</h2>
                    <p class="text-muted">Seviyenize özel İngilizce hikaye üretin. Okurken <strong>kelimeye sol tıklayarak</strong> (mobilde dokunarak) kelimenin Türkçesini, <strong>cümleye sağ tıklayarak</strong> (mobilde uzun basarak veya <code>🇹🇷</code> simgesine dokunarak) tüm cümlenin Türkçesini pop-up ile görün.</p>

                    <div class="setup-section-block">
                        <h4>1. İngilizce Seviyesi (CEFR)</h4>
                        <div class="scenario-pills" data-storygrp="cefrLevel">
                            ${["A1", "A2", "B1", "B2", "C1"].map(l => `
                                <button type="button" class="scenario-pill ${cfg.cefrLevel === l ? "active" : ""}" data-val="${l}">${l}</button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. Hikaye Türü / Konusu</h4>
                        <div class="scenario-pills" data-storygrp="topic">
                            ${["Günlük Hayat", "Gizem & Macera", "Bilim Kurgu", "Seyahat", "İş & Kariyer", "Komedi & Sürpriz"].map(tp => `
                                <button type="button" class="scenario-pill ${cfg.topic === tp ? "active" : ""}" data-val="${tp}">${tp}</button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Hikaye Uzunluğu</h4>
                        <div class="scenario-pills" data-storygrp="lengthMode">
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "short" ? "active" : ""}" data-val="short">🐣 Kısa (~7 Cümle)</button>
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "medium" ? "active" : ""}" data-val="medium">🌱 Orta (~10 Cümle)</button>
                            <button type="button" class="scenario-pill ${cfg.lengthMode === "long" ? "active" : ""}" data-val="long">🌳 Uzun (~13 Cümle)</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.5rem;">
                        <button type="button" class="btn btn-primary" id="btn-launch-story-reader">📖 Hikaye Oluştur ve Oku ➔</button>
                    </div>
                </div>
            `;

            container.querySelectorAll("[data-storygrp] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-storygrp]").getAttribute("data-storygrp");
                    cfg[grp] = btn.getAttribute("data-val");
                    draw();
                });
            });

            document.getElementById("btn-launch-story-reader")?.addEventListener("click", () => {
                this.startStoryReaderSession(cfg);
            });
        };

        draw();
    }

    positionStoryPopup(popupEl, clientX, clientY) {
        popupEl.style.display = "block";
        if (window.innerWidth <= 768) return; // Mobilde CSS bottom-sheet olarak yerleşir
        const popW = popupEl.offsetWidth || 340;
        const popH = popupEl.offsetHeight || 160;
        let left = Math.min(Math.max(12, clientX - popW / 2), window.innerWidth - popW - 12);
        let top = clientY + 14;
        if (top + popH > window.innerHeight - 12) {
            top = Math.max(12, clientY - popH - 14);
        }
        popupEl.style.left = `${left}px`;
        popupEl.style.top = `${top}px`;
    }

    async startStoryReaderSession(cfg) {
        const container = document.getElementById("story-reader-container");
        const popupEl = document.getElementById("story-translate-popup");
        this.setMobileFocusMode(true);

        const allVocab = await window.dbManager.getAll("vocabulary");
        const vocabMap = new Map();
        for (const v of allVocab) {
            if (v.term) vocabMap.set(v.term.toLowerCase(), v);
        }
        const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
        const learningWords = shuffle(allVocab.filter(v => v.status === "learning" || v.status === "review")).slice(0, 6);

        container.innerHTML = `<div class="glass-panel practice-setup-card" style="text-align:center;padding:2.5rem;">⏳ Yapay zeka <strong>${cfg.cefrLevel}</strong> seviyesinde, <strong>${cfg.topic}</strong> türünde interaktif İngilizce hikaye yazıyor...</div>`;

        const story = await window.geminiService.generateInteractiveStory(cfg.topic, cfg.cefrLevel, cfg.lengthMode, learningWords);
        const sentences = story.sentences || [];
        const wordTrCache = new Map();

        const renderSentenceTokens = (enText, sIdx) => {
            const parts = (enText || "").split(/([A-Za-z']+)/);
            return parts.map(part => {
                if (/^[A-Za-z']+$/.test(part)) {
                    const clean = part.replace(/^'+|'+$/g, "");
                    if (clean) {
                        return `<span class="story-word" data-word="${clean}" data-sidx="${sIdx}">${part}</span>`;
                    }
                }
                return part;
            }).join("");
        };

        container.innerHTML = `
            <div class="glass-panel practice-setup-card">
                <div class="focus-quiz-topbar">
                    <button type="button" class="btn btn-secondary btn-sm focus-back-btn" id="btn-story-back">← Ayarlar</button>
                    <span class="tag-badge tag-cefr">${cfg.cefrLevel} • ${cfg.topic}</span>
                    <div style="display:flex;gap:0.4rem;">
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-story-listen-all">🔊 Tümünü Dinle</button>
                        <button type="button" class="btn btn-primary btn-sm" id="btn-story-new">🔄 Yeni Hikaye</button>
                    </div>
                </div>

                <div style="margin:0.65rem 0 0.85rem;">
                    <h2>${story.title || "English Story"}</h2>
                    <small class="text-muted">🖱️ <strong>Sol Tık / Dokun:</strong> Kelime çevirisi • 🖱️ <strong>Sağ Tık / Uzun Bas / 🇹🇷:</strong> Cümle çevirisi</small>
                </div>

                <div class="story-paper" id="story-paper-body">
                    ${sentences.map((s, idx) => `
                        <span class="story-sentence" data-sidx="${idx}">${renderSentenceTokens(s.en, idx)}</span><button type="button" class="story-sent-tr-btn" data-sidx="${idx}" title="Bu cümleyi Türkçeye çevir (veya cümleye sağ tıkla)">🇹🇷</button>
                    `).join(" ")}
                </div>

                <div class="form-actions" style="justify-content:flex-end;margin-top:1.1rem;">
                    <button type="button" class="btn btn-accent" id="btn-story-finish">✅ Okumayı Tamamla (+25 XP)</button>
                </div>
            </div>
        `;

        const hidePopup = () => {
            if (popupEl) popupEl.style.display = "none";
            container.querySelectorAll(".active-word, .active-sent").forEach(el => {
                el.classList.remove("active-word", "active-sent");
            });
        };

        const showSentencePopup = (sIdx, x, y) => {
            const sent = sentences[sIdx];
            if (!sent || !popupEl) return;
            hidePopup();
            const sentEl = container.querySelector(`.story-sentence[data-sidx="${sIdx}"]`);
            if (sentEl) sentEl.classList.add("active-sent");

            popupEl.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.45rem;">
                    <span class="tag-badge tag-cefr">🇹🇷 Cümle Çevirisi</span>
                    <div style="display:flex;gap:0.35rem;">
                        <button type="button" class="icon-btn" id="btn-pop-speak" style="padding:0.15rem 0.5rem;">🔊</button>
                        <button type="button" class="icon-btn" id="btn-pop-close" style="padding:0.15rem 0.5rem;">✕</button>
                    </div>
                </div>
                <div style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:0.4rem;">"${sent.en}"</div>
                <div style="font-size:0.98rem;font-weight:700;color:var(--text-primary);">${sent.tr}</div>
            `;
            this.positionStoryPopup(popupEl, x, y);
            document.getElementById("btn-pop-close")?.addEventListener("click", hidePopup);
            document.getElementById("btn-pop-speak")?.addEventListener("click", () => {
                this.speakEnglish(sent.en, { force: true, delayMs: 80 });
            });
        };

        const showWordPopup = async (wordStr, sIdx, wordEl, x, y) => {
            if (!wordStr || !popupEl) return;
            hidePopup();
            wordEl.classList.add("active-word");

            const lower = wordStr.toLowerCase();
            const sentEn = sentences[sIdx]?.en || "";
            const localMatch = vocabMap.get(lower)
                || vocabMap.get(lower.replace(/(s|es|ed|ing)$/, ""))
                || null;

            const renderWordContent = (trVal, posVal, noteVal, existingItem) => {
                popupEl.innerHTML = `
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.35rem;">
                        <div>
                            <strong style="font-size:1.1rem;color:var(--accent-primary);">${wordStr}</strong>
                            <span class="tag-badge" style="margin-left:0.3rem;">${posVal || "word"}</span>
                        </div>
                        <div style="display:flex;gap:0.35rem;">
                            <button type="button" class="icon-btn" id="btn-pop-speak" style="padding:0.15rem 0.5rem;">🔊</button>
                            <button type="button" class="icon-btn" id="btn-pop-close" style="padding:0.15rem 0.5rem;">✕</button>
                        </div>
                    </div>
                    <div style="font-size:1rem;font-weight:700;margin-bottom:0.25rem;">${trVal}</div>
                    ${noteVal ? `<div class="text-muted" style="font-size:0.8rem;margin-bottom:0.45rem;">${noteVal}</div>` : ""}
                    <button type="button" class="btn btn-primary btn-sm" id="btn-pop-add-learn" style="width:100%;margin-top:0.35rem;">
                        ${existingItem ? "🌱 Öğreniliyor Listesine Al" : "➕ Havuza & Öğreniliyor Listesine Ekle"}
                    </button>
                `;
                this.positionStoryPopup(popupEl, x, y);
                document.getElementById("btn-pop-close")?.addEventListener("click", hidePopup);
                document.getElementById("btn-pop-speak")?.addEventListener("click", () => {
                    this.speakEnglish(wordStr, { force: true, delayMs: 80 });
                });
                document.getElementById("btn-pop-add-learn")?.addEventListener("click", async () => {
                    if (existingItem) {
                        await window.dbManager.updateWordSRS(existingItem.id, "learn");
                        this.showToast(`🌱 "${existingItem.term}" Öğreniliyor listesine alındı!`);
                    } else {
                        await window.dbManager.importBulkVocabulary([{
                            term: lower,
                            category: "word",
                            partOfSpeech: posVal || "word",
                            cefr: cfg.cefrLevel,
                            meanings: [{ tr: trVal, context: "Hikaye", example: sentEn, exampleTr: sentences[sIdx]?.tr || "" }]
                        }]);
                        const freshAll = await window.dbManager.getAll("vocabulary");
                        const addedItem = freshAll.find(v => (v.term || "").toLowerCase() === lower);
                        if (addedItem) {
                            vocabMap.set(lower, addedItem);
                            await window.dbManager.updateWordSRS(addedItem.id, "learn");
                        }
                        this.showToast(`➕ "${lower}" havuza eklendi ve Öğreniliyor olarak işaretlendi!`);
                    }
                    hidePopup();
                });
            };

            if (localMatch) {
                const trMain = localMatch.meanings?.[0]?.tr || "";
                const trExtra = localMatch.meanings?.[1]?.tr ? `Diğer anlam: ${localMatch.meanings[1].tr}` : "";
                renderWordContent(trMain, localMatch.partOfSpeech, trExtra, localMatch);
                return;
            }

            const cacheKey = `${lower}::${sIdx}`;
            if (wordTrCache.has(cacheKey)) {
                const c = wordTrCache.get(cacheKey);
                renderWordContent(c.tr, c.pos, c.note, null);
                return;
            }

            popupEl.innerHTML = `<div class="text-muted">⏳ <strong>${wordStr}</strong> çevriliyor...</div>`;
            this.positionStoryPopup(popupEl, x, y);
            const res = await window.geminiService.translateWordInContext(wordStr, sentEn);
            if (res) {
                wordTrCache.set(cacheKey, res);
                renderWordContent(res.tr, res.pos, res.note, null);
            }
        };

        const paper = document.getElementById("story-paper-body");

        // Sol Tık (Kelime Çevirisi) & 🇹🇷 Butonu (Cümle Çevirisi)
        paper.addEventListener("click", (e) => {
            e.stopPropagation();
            const trBtn = e.target.closest(".story-sent-tr-btn");
            if (trBtn) {
                const sIdx = parseInt(trBtn.getAttribute("data-sidx"), 10);
                showSentencePopup(sIdx, e.clientX, e.clientY);
                return;
            }
            const wordEl = e.target.closest(".story-word");
            if (wordEl) {
                const w = wordEl.getAttribute("data-word");
                const sIdx = parseInt(wordEl.getAttribute("data-sidx"), 10);
                showWordPopup(w, sIdx, wordEl, e.clientX, e.clientY);
            }
        });

        // Sağ Tık (Desktop Cümle Çevirisi Pop-up)
        paper.addEventListener("contextmenu", (e) => {
            const sentEl = e.target.closest(".story-sentence");
            if (!sentEl) return;
            e.preventDefault();
            e.stopPropagation();
            const sIdx = parseInt(sentEl.getAttribute("data-sidx"), 10);
            showSentencePopup(sIdx, e.clientX, e.clientY);
        });

        // Mobil Uzun Basma (480ms) -> Cümle Çevirisi Pop-up
        let longPressTimer = null;
        paper.addEventListener("touchstart", (e) => {
            const sentEl = e.target.closest(".story-sentence");
            if (!sentEl) return;
            const touch = e.touches?.[0];
            const sIdx = parseInt(sentEl.getAttribute("data-sidx"), 10);
            longPressTimer = setTimeout(() => {
                longPressTimer = null;
                showSentencePopup(sIdx, touch?.clientX || 100, touch?.clientY || 200);
            }, 480);
        }, { passive: true });
        ["touchend", "touchmove", "touchcancel"].forEach(evName => {
            paper.addEventListener(evName, () => {
                if (longPressTimer) {
                    clearTimeout(longPressTimer);
                    longPressTimer = null;
                }
            }, { passive: true });
        });

        const closeOnOutsideClick = (e) => {
            if (popupEl.style.display === "block" && !popupEl.contains(e.target) && !paper.contains(e.target)) {
                hidePopup();
            }
        };
        document.addEventListener("click", closeOnOutsideClick);

        document.getElementById("btn-story-back")?.addEventListener("click", () => {
            document.removeEventListener("click", closeOnOutsideClick);
            hidePopup();
            this.renderStoryReaderSetup();
        });
        document.getElementById("btn-story-new")?.addEventListener("click", () => {
            document.removeEventListener("click", closeOnOutsideClick);
            hidePopup();
            this.startStoryReaderSession(cfg);
        });
        document.getElementById("btn-story-listen-all")?.addEventListener("click", () => {
            const fullEn = sentences.map(s => s.en).join(" ");
            this.speakEnglish(fullEn, { force: true, delayMs: 80, rate: 0.86 });
        });
        document.getElementById("btn-story-finish")?.addEventListener("click", async () => {
            document.removeEventListener("click", closeOnOutsideClick);
            hidePopup();
            await window.dbManager.logDailyActivity(25, 0, null, { storiesDelta: 1, readingSentencesDelta: sentences.length });
            await this.updateHUD();
            this.launchConfetti();
            this.showToast("📖 Hikaye okuması tamamlandı! (+25 XP)");
            this.renderStoryReaderSetup();
        });
    }

    // =========================================================================
    // 6.G DİNLEME PRATİĞİ (KELİME VEYA CÜMLE DİNLE & YAZ)
    // =========================================================================
    async renderListeningPracticeSetup() {
        this.clearActiveQuizListeners();
        this.setMobileFocusMode(false);
        const container = document.getElementById("listening-practice-container");
        if (!container) return;

        const allVocab = await window.dbManager.getAll("vocabulary");
        const profile = await window.dbManager.get("settings", "profile");

        const cfg = {
            mode: "word", // 'word' | 'sentence'
            poolMode: "learning", // 'learning' | 'all' | 'mistakes'
            cefrLevel: profile?.cefrLevel || "ALL", // 'ALL' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1'
            count: 10 // 10 | 20 | 0 (Sonsuz)
        };

        const learningCnt = allVocab.filter(v => v.status === "learning" || v.status === "review").length;
        const activeCnt = allVocab.filter(v => v.status !== "mastered").length;
        const mistakeCnt = allVocab.filter(v => (v.mistakeCount || 0) > 0 && v.status !== "mastered").length;

        const draw = () => {
            container.innerHTML = `
                <div class="glass-panel practice-setup-card">
                    <span class="quest-day-tag">KULAK &amp; İMLA EĞİTİMİ</span>
                    <h2>🎧 Dinleme Pratiği (Dinle &amp; Yaz)</h2>
                    <p class="text-muted">Önce İngilizce kelimeyi veya cümleyi metni görmeden dinleyin, ardından duyduğunuzu İngilizce olarak yazın. Doğru yazdığınızda otomatik olarak sonrakine geçer.</p>

                    <div class="setup-section-block">
                        <h4>1. Ne Dinlemek İstersiniz?</h4>
                        <div class="setup-choice-grid" data-lgrp="mode">
                            <button type="button" class="setup-choice-tile ${cfg.mode === "word" ? "active" : ""}" data-val="word">
                                <strong><span>📘 Kelime Dinleme</span></strong>
                                <small>İngilizce kelimeleri ve kalıpları dinleyip doğru yazılışını yazın</small>
                            </button>
                            <button type="button" class="setup-choice-tile ${cfg.mode === "sentence" ? "active" : ""}" data-val="sentence">
                                <strong><span>✍️ Cümle Dinleme</span></strong>
                                <small>Kısa ve doğal İngilizce cümleleri dinleyip duyduğunuzu yazın</small>
                            </button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>2. Kelime / İçerik Havuzu</h4>
                        <div class="scenario-pills" data-lgrp="poolMode">
                            <button type="button" class="scenario-pill ${cfg.poolMode === "learning" ? "active" : ""}" data-val="learning">🌱 Öğreniliyor / Tekrar (${learningCnt})</button>
                            <button type="button" class="scenario-pill ${cfg.poolMode === "all" ? "active" : ""}" data-val="all">🎲 Tüm Aktif Havuz (${activeCnt})</button>
                            <button type="button" class="scenario-pill ${cfg.poolMode === "mistakes" ? "active" : ""}" data-val="mistakes">⚠️ Hata Yapılanlar (${mistakeCnt})</button>
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>3. Seviye (CEFR)</h4>
                        <div class="scenario-pills" data-lgrp="cefrLevel">
                            ${["ALL", "A1", "A2", "B1", "B2", "C1"].map(l => `
                                <button type="button" class="scenario-pill ${cfg.cefrLevel === l ? "active" : ""}" data-val="${l}">
                                    ${l === "ALL" ? "🔀 Tüm Seviyeler" : l}
                                </button>
                            `).join("")}
                        </div>
                    </div>

                    <div class="setup-section-block">
                        <h4>4. Soru Sayısı</h4>
                        <div class="scenario-pills" data-lgrp="count">
                            <button type="button" class="scenario-pill ${cfg.count === 10 ? "active" : ""}" data-val="10">10 Soru</button>
                            <button type="button" class="scenario-pill ${cfg.count === 20 ? "active" : ""}" data-val="20">20 Soru</button>
                            <button type="button" class="scenario-pill ${cfg.count === 0 ? "active" : ""}" data-val="0">∞ Sonsuz Mod</button>
                        </div>
                    </div>

                    <div class="form-actions" style="justify-content:flex-end;margin-top:1.5rem;">
                        <button type="button" class="btn btn-primary" id="btn-launch-listening-practice">🎧 Dinleme Pratiğini Başlat ➔</button>
                    </div>
                </div>
            `;

            container.querySelectorAll("[data-lgrp] [data-val]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const grp = btn.closest("[data-lgrp]").getAttribute("data-lgrp");
                    let val = btn.getAttribute("data-val");
                    if (grp === "count") val = parseInt(val, 10);
                    cfg[grp] = val;
                    draw();
                });
            });

            document.getElementById("btn-launch-listening-practice")?.addEventListener("click", () => {
                this.startListeningPracticeSession(cfg);
            });
        };

        draw();
    }

    async startListeningPracticeSession(cfg) {
        const container = document.getElementById("listening-practice-container");
        const allVocab = await window.dbManager.getAll("vocabulary");
        const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);

        let pool = allVocab.filter(v => v.status !== "mastered");
        if (cfg.poolMode === "learning") {
            const l = pool.filter(v => v.status === "learning" || v.status === "review");
            if (l.length > 0) pool = l;
        } else if (cfg.poolMode === "mistakes") {
            const m = pool.filter(v => (v.mistakeCount || 0) > 0);
            if (m.length > 0) pool = m;
        }
        if (cfg.cefrLevel !== "ALL") {
            const byLvl = pool.filter(v => v.cefr === cfg.cefrLevel);
            if (byLvl.length > 0) pool = byLvl;
        }

        // Kelime veya Cümle aday havuzu oluştur
        let entries = [];
        if (cfg.mode === "word") {
            entries = pool.map(v => ({
                en: v.term,
                tr: v.meanings?.[0]?.tr || "",
                cefr: v.cefr || "B1",
                meta: v.partOfSpeech || "word"
            }));
        } else {
            for (const v of pool) {
                for (const m of (v.meanings || [])) {
                    if (m.example && m.example.trim().split(/\s+/).length >= 3 && !m.example.includes("Example sentence with")) {
                        entries.push({
                            en: m.example.trim(),
                            tr: m.exampleTr || m.tr || "",
                            cefr: v.cefr || "B1",
                            meta: `Hedef: ${v.term}`
                        });
                    }
                }
            }
            if (entries.length < 5 && window.geminiService?.getSimpleA1A2Pool) {
                const extra = window.geminiService.getSimpleA1A2Pool("Günlük Hayat", cfg.cefrLevel === "ALL" ? "A2" : cfg.cefrLevel);
                for (const s of extra) {
                    if (s.referenceEnglish) {
                        entries.push({ en: s.referenceEnglish, tr: s.turkish || "", cefr: cfg.cefrLevel === "ALL" ? "A2" : cfg.cefrLevel, meta: "Günlük Cümle" });
                    }
                }
            }
        }

        if (entries.length === 0) {
            this.showToast("⚠️ Seçtiğiniz filtrede dinleme içeriği bulunamadı. Lütfen başka bir seviye/havuz seçin.");
            return;
        }

        const isInfinite = cfg.count === 0;
        const buildBatch = () => shuffle(entries).slice(0, isInfinite ? Math.min(25, entries.length) : cfg.count);
        let items = buildBatch();

        this.setMobileFocusMode(true);
        let idx = 0;
        let totalSolved = 0;
        let correctCount = 0;

        const normText = (s) => (s || "")
            .toLowerCase()
            .replace(/[^a-z0-9'\s]/g, " ")
            .replace(/\s+/g, " ")
            .trim();

        const renderStep = () => {
            this.clearActiveQuizListeners();
            const item = items[idx];
            const progressPct = isInfinite ? 100 : Math.round(((idx + 1) / items.length) * 100);
            let stepDone = false;
            let revealed = false;

            const advance = async () => {
                if (stepDone) return;
                stepDone = true;
                this.clearActiveQuizListeners();
                totalSolved++;
                if (isInfinite) {
                    if (totalSolved % 5 === 0) {
                        await window.dbManager.logDailyActivity(10, 0, null, { listeningDelta: 5 });
                        await this.updateHUD();
                    }
                    if (idx < items.length - 1) {
                        idx++;
                    } else {
                        items = buildBatch();
                        idx = 0;
                    }
                    renderStep();
                    return;
                }
                if (idx < items.length - 1) {
                    idx++;
                    renderStep();
                } else {
                    await window.dbManager.logDailyActivity(35, 0, null, { listeningDelta: Math.max(1, correctCount) });
                    await this.updateHUD();
                    this.launchConfetti();
                    this.showToast(`🎉 Dinleme pratiği tamamlandı! (${correctCount}/${items.length} doğru • +35 XP)`);
                    this.renderListeningPracticeSetup();
                }
            };

            container.innerHTML = `
                <div class="glass-panel practice-setup-card focus-quiz-card">
                    <div class="focus-quiz-topbar">
                        <button type="button" class="btn btn-secondary btn-sm focus-back-btn" id="btn-listen-exit">← Çık</button>
                        <div class="focus-quiz-progress-wrap">
                            <div class="quiz-progress-track">
                                <div class="quiz-progress-fill" style="width:${progressPct}%"></div>
                            </div>
                            <span class="focus-quiz-counter">${isInfinite ? `∞ Soru #${totalSolved + 1} (✓${correctCount})` : `${idx + 1} / ${items.length}`}</span>
                        </div>
                        <span class="tag-badge tag-cefr">${item.cefr}</span>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-listen-skip">Geç ⏭️</button>
                    </div>

                    <div class="quiz-container-box pron-stage-box">
                        <small class="text-muted">${cfg.mode === "word" ? "İngilizce kelimeyi dinleyin ve aşağıya yazın:" : "İngilizce cümleyi dinleyin ve duyduğunuzu aşağıya yazın:"}</small>

                        <div class="pron-listen-row" style="margin:1.25rem 0;">
                            <button type="button" class="btn btn-primary" id="btn-listen-play-normal">🔊 Tekrar Dinle</button>
                            <button type="button" class="btn btn-secondary" id="btn-listen-play-slow">🐢 Yavaş Dinle (0.65x)</button>
                            <button type="button" class="btn btn-warning btn-sm" id="btn-listen-reveal">👁️ ${cfg.mode === "word" ? "Kelimeyi Göster" : "Cümleyi Göster"}</button>
                        </div>

                        <div id="listen-reveal-box" class="hint-reveal-box" style="display:none;text-align:left;max-width:600px;margin:0 auto 1rem;"></div>

                        <div class="form-group" style="max-width:600px;margin:0.5rem auto 0;text-align:left;">
                            <div class="input-with-btn">
                                <input type="text" id="listen-user-input" class="form-input" autocomplete="off" spellcheck="false"
                                    placeholder="Duyduğunuz İngilizce metni yazın (Enter ile kontrol et)..." />
                                <button type="button" class="btn btn-primary" id="btn-listen-check">✅ Kontrol Et</button>
                            </div>
                        </div>

                        <div id="listen-feedback-area" style="max-width:600px;margin:0.85rem auto 0;text-align:left;"></div>
                    </div>
                </div>
            `;

            const inputEl = document.getElementById("listen-user-input");
            const revealBox = document.getElementById("listen-reveal-box");
            const fbArea = document.getElementById("listen-feedback-area");

            setTimeout(() => inputEl && inputEl.focus(), 50);
            this.speakEnglish(item.en, { force: true, delayMs: 220, rate: 0.88 });

            document.getElementById("btn-listen-exit")?.addEventListener("click", () => this.renderListeningPracticeSetup());
            document.getElementById("btn-listen-skip")?.addEventListener("click", () => advance());
            document.getElementById("btn-listen-play-normal")?.addEventListener("click", () => {
                this.speakEnglish(item.en, { force: true, delayMs: 80, rate: 0.88 });
                inputEl?.focus();
            });
            document.getElementById("btn-listen-play-slow")?.addEventListener("click", () => {
                this.speakEnglish(item.en, { force: true, delayMs: 80, rate: 0.65 });
                inputEl?.focus();
            });
            document.getElementById("btn-listen-reveal")?.addEventListener("click", () => {
                revealed = true;
                revealBox.style.display = "block";
                revealBox.innerHTML = `
                    <div><strong>👁️ İngilizce:</strong> <code style="font-size:1rem;">${item.en}</code></div>
                    ${item.tr ? `<div class="text-muted" style="margin-top:0.2rem;">🇹🇷 ${item.tr}</div>` : ""}
                    <small class="text-muted">Pekiştirmek için aşağıya yazıp Enter'a basabilir veya Geç'e tıklayabilirsiniz.</small>
                `;
                inputEl?.focus();
            });

            const checkAnswer = () => {
                if (stepDone) return;
                const typed = normText(inputEl.value);
                const expected = normText(item.en);
                if (!typed) {
                    this.showToast("⚠️ Lütfen duyduğunuzu yazın.");
                    return;
                }
                const sim = this.computePronunciationSimilarity(typed, expected);
                const isOk = typed === expected || (cfg.mode === "sentence" && sim >= 92);

                if (isOk) {
                    if (!revealed) correctCount++;
                    inputEl.disabled = true;
                    inputEl.style.borderColor = "var(--accent-primary)";
                    fbArea.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(16,185,129,0.2);color:#34d399;">
                            ✅ <strong>Harika! Doğru Yazdın!</strong> <code>${item.en}</code>
                            ${item.tr ? `<br><small style="opacity:0.9;">🇹🇷 ${item.tr}</small>` : ""}
                        </div>`;
                    this._quizAutoAdvanceTimer = setTimeout(() => advance(), 850);
                } else {
                    fbArea.innerHTML = `
                        <div class="feedback-banner" style="background:rgba(239,68,68,0.18);color:#f87171;">
                            ❌ Tam eşleşmedi (%${sim} benzerlik). <strong>🐢 Yavaş Dinle</strong> ile tekrar dinleyin veya <strong>👁️ Göster</strong> butonunu kullanın.
                        </div>`;
                }
            };

            document.getElementById("btn-listen-check")?.addEventListener("click", checkAnswer);
            inputEl?.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    checkAnswer();
                }
            });
        };

        renderStep();
    }

    // =========================================================================
    // 7. KONFETİ KUTLAMA ANİMASYONU & TOAST BİLDİRİMİ
    // =========================================================================
    launchConfetti() {
        const canvas = document.getElementById("confetti-canvas");
        const ctx = canvas.getContext("2d");
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;

        const pieces = Array.from({ length: 110 }, () => ({
            x: Math.random() * canvas.width,
            y: Math.random() * -canvas.height,
            size: Math.random() * 8 + 5,
            speedY: Math.random() * 4 + 2.5,
            speedX: (Math.random() - 0.5) * 3,
            color: ["#10b981", "#6366f1", "#f59e0b", "#ec4899", "#06b6d4"][Math.floor(Math.random() * 5)]
        }));

        let frames = 0;
        const animate = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            pieces.forEach(p => {
                p.y += p.speedY;
                p.x += p.speedX;
                ctx.fillStyle = p.color;
                ctx.fillRect(p.x, p.y, p.size, p.size);
            });
            frames++;
            if (frames < 160) {
                requestAnimationFrame(animate);
            } else {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }
        };
        animate();
    }

    showToast(message) {
        const container = document.getElementById("toast-container");
        const el = document.createElement("div");
        el.className = "toast-msg";
        el.textContent = message;
        container.appendChild(el);
        setTimeout(() => {
            el.remove();
        }, 3800);
    }
}

window.addEventListener("DOMContentLoaded", () => {
    window.uiController = new UIController();
    window.uiController.init();
});
