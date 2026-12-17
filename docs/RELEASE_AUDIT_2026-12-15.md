# Quizer və Mimo buraxılış yoxlaması · 15 dekabr 2026

**Cari vəziyyət** — 105 bənd saxlanılır. #89–105 üzrə bu branch-in dəyişiklikləri yayımlanmayıb. Bu mərhələdə canlı bazaya, workflow versiyalarına, Hosting və Pages saytlarına müdaxilə edilməyib. Model çağırışı edilməyib. [İcra planı və ölçmələr](AI_TASK_CONTEXT_PLAN_2026-12-15.md) kodla işləyən hissələri ayrıca sınaqdan keçən hissələrdən ayırır.

**Əvvəlki buraxılış** — Quizer Firebase və [Pages](https://github.com/azmath25/quizer/actions/runs/49555829718) üçün c8746bf, [Mimo Pages](https://github.com/azmath25/mimo/actions/runs/49548685219) üçün 7d1e92b təsdiqlənmişdi. Router v2 bir sintetik sorğunu canlı model ilə tamamlamışdı. Bu, yeni branch-in canlı qəbul testi sayılmır.

Quizer üçün bu sənədin olduğu revision commit-i istifadə edin. Mimo backend üçün [6151a30](https://github.com/azmath25/mimo-backend/commit/6151a305c880de27076e5c8ca541ffdc362dbd45) və Mimo UI üçün [7d1e92b](https://github.com/azmath25/mimo/commit/7d1e92ba5ea776ded328181453cddc85a27950ea) yoxlanıb. Mimo frontend dəyişiklikləri testlərə aiddir. Studio üzrə köhnə nəzarət heşi ilə fərq ayrıca müqayisə edilib. Dörd əlavə sətir qrupu fiqur planlaması və native konfiqurasiyanın saxlanması ilə bağlıdır.

## 17 dekabr 2026 · Quizer interfeysinin yekun lokal yoxlaması

- [x] #1–3. Router-in 15 səhifəsi, AI Studio və ümumi menyu React, TypeScript və Vite ilə yığılır. Son 8 səhifə giriş sorğusu, profil, LaTeX bələdçisi, sual redaktoru, sual bankı, quiz idarəetməsi, admin paneli və nəticələrdir. Əlyazma, MathJax, bəzi siyahı sətirləri, dialoqlar və məlumat əməliyyatları mövcud JavaScript modullarında qalıb.
- [x] 320, 390 və 1280 piksel enində yeni səhifələr, filtr sahələrinin eni, düymələrin üst-üstə düşməməsi, gizli nəticələr, rol üzrə əməliyyatlar və tələb olunan anda siyahı yükləmə sınaqdan keçdi. Sınaq zamanı brauzerin API sorğularına əvvəlcədən hazırlanmış cavablar verildi.
- [x] #29, #32, #38. Sualın yeni versiyası saxlanandan sonra quiz draftına yazı yarımçıq qaldıqda, növbəti saxlama yalnız çatışmayan əlaqəni yeniləyir. Brauzerdə həm birbaşa, həm də səhifə yeniləndən sonra təkrar cəhd yoxlanıldı. Dəyişdirilmiş və ya silinmiş əlaqə aşkar ediləndə köhnə sorğu tətbiq edilmir.
- [x] #41–47. Firebase emulatorundan alınmış şagird cəhdi XeLaTeX ilə yığıldı. Poppler mətnin və şəklin PDF-də olduğunu yoxladı. 35 suallıq ayrıca nümunədə 11-ci sualın `\hline` cədvəli, Azərbaycan hərfləri və şəkil də yoxlamadan keçdi.
- [x] 764 əsas test, 174 Functions testi və 110 inteqrasiya və icazə testi keçdi. Staging testi öz müvəqqəti qovluğunda işləyir. Testdən əvvəl və sonra `dist/js/firebase-config.js` faylının SHA-256 dəyəri eyni qaldı.
- [x] #51–52. Chromium-da 120 ms sorğu gecikməsi ilə aparılan bir lokal müqayisədə 100 suallıq quizin ilk cavab sahəsi ilk açılışda 775 ms, keşdən təkrar açılışda 389 ms sonra hazır oldu. İrəli və geri keçidin açıq olduğu sınaqda növbəti sualın DOM-a əlavə olunması 6 ms çəkdi. Canlı sürət ayrıca ölçülməlidir.
- [ ] #60, #75–80, #103, #105. Canlı buraxılış, uzaq PDF kompilyatoru, real hesablar, fiziki Safari sınağı və yeni versiyada Gemini qənaəti açıqdır. 17 dekabrda Mimo-nun son 7 gün üzrə ümumi statistikasında 107 Gemini sorğusu və 258 933 giriş tokeni qeydə alınıb. Keşdən oxunan token sayı 0 olub. Bu məlumat buraxılışdan əvvəlki trafikə aiddir. Yeni ödənişli model çağırışı edilməyib.

## 16 dekabr 2026 · Auditdən sonrakı düzəlişlər

- [x] #29, #32, #38, #45, #95, #100. Redaktor hər təsdiqlənən paketdən sonra növbəti versiyanı, qalan əməliyyatları və şəkil nüsxəsinin ID-sini cihazda saxlayır. 21 silinmə sınağında ilk 20 təsdiqdən sonra bağlantı kəsildi. Restore yalnız sonuncunu göndərdi. Başqa tabda dəyişmiş təsvir lokal başlıqla birlikdə qorundu. Eyni sahənin iki fərqli redaktəsi, paralel struktur dəyişikliyi və versiyasız köhnə nüsxələr üçün xəbərdarlıq göstərilir.
- [x] #41–47. Şagirdin nəticə səhifəsində şəxsi, təqdim edilmiş və ya vaxtı başa çatmış cəhd üçün maksimum 100 suallıq PDF var. Server saxlanmış sual və variant sırasından istifadə edir. Cavab, qiymət və izah ixrac edilmir. Aktiv, tərk edilmiş və başqasına aid cəhdlər rədd edilir. Yoxlama üçün emulyatorun nəticə məlumatları və brauzerdə sınaq PDF cavabı istifadə olunub.
- [x] #51, #52, #74, #90. Cavab və draft yazıları əlaqəsiz siyahıların keşini saxlayır. İcazə dəyişiklikləri və tanınmayan yazılar tam təmizləmə aparır. Aydın ipucu və sadə tənlik sorğuları model ilə əlavə təsnifat tələb etmir. Mobil rol sınağı menyunu açaraq yoxlayır.
- [ ] #60, #75–80, #103, #105. Yeni versiya hələ yayımlanmayıb. Canlı PDF, hesablar, Gemini üzrə real qənaət və açıq rezervlər ayrıca yoxlanmalıdır. Yeni versiyanın backend hissəsində mimoQuizPdf və AI marşrutlaşdırma dəyişib. Pages workflow-u main-də əvvəlki commit-ə bağlıdır. Təsdiqlənmiş buraxılış üçün commit və Firebase markerini birlikdə yoxlayın.

## 16 dekabr 2026 · Quizer interfeysi

React, TypeScript və Vite ilə ümumi menyu, ana səhifə, quiz kataloqu, giriş, müəllim paneli və fəaliyyət səhifəsi yenidən quruldu. Əvvəlki Σ loqosu və rənglər saxlanıldı. Şriftlər saytdan yüklənir. Naviqasiya açıq və ya bağlı vəziyyəti həmin brauzer vərəqində saxlayır. Mövcud sessiya, keş və icazə yoxlamaları işlədilir.

Quiz, redaktor və AI Studio üçün ayrıca React girişləri əlavə edildi. Sual və cavab forması, taymer, naviqasiya, redaktor, import, önbaxış, çatın yazı sahəsi, mesajlar, sənəd siyahısı və əlaqəli işlər komponentlərə keçirildi. Əlyazma, MathJax, icazə, saxlanma və Mimo əməliyyatları mövcud JavaScript modullarında qalır. AI işlərinin təfərrüatları və səhifə yoxlama alətləri hələ ayrıca DOM elementləri yaradır. [Yığma və sınaq qaydası](../frontend/README.md) yeni komponentlərin harada dəyişdirildiyini göstərir.

Lokal Chromium sınağında qonaq, şagird, müəllim və admin üçün 320–1366 piksel aralığında beş ssenari yoxlanıldı. Naviqasiya və köməkçi 12 ekran enində 100% və 125% mətn ölçüsü ilə yoxlanıldı. MathJax kəsr, inteqral və `\hline` olan cədvəli göstərdi. Sınaqlarda hesablar və API cavabları imitasiya edildi. Canlı giriş, PDF və fayl göndərilməsi, fiziki telefonda Safari yoxlaması qalır. Bu mərhələdə deploy edilmədi.

### Quiz və Studio yoxlaması

- 760 avtomatik test keçdi. Komponentlər üçün əvvəlki HTML yoxlamaları yeni TSX mənbələrinə və yığılmış paketə uyğunlaşdırıldı.
- 390 və 1280 px ölçülərdə sualın yerini dəyişmək, silmək, başlığı ayrıca saxlamaq, önbaxışda sual seçmək, nümunə importu, quizə başlamaq, bayraq, cavabı təmizləmək və növbəti suala keçmək yoxlanıldı.
- AI Studio 320, 390 və 1280 px ölçülərdə sınaqdan keçdi. Testlərdə Mimo və Firebase cavabları imitasiya edildi.
- Yayımdan əvvəl hər iki canlı saytda qonaq kimi iki açıq quiz göründü. Firebase Hosting d0d8093, GitHub Pages 22fb8f4 versiyasını göstərirdi. Yeni versiyanın canlı qəbul testi ayrıca aparılmalıdır.

## P0 və P1 üzrə nəticələr

- [x] Quiz oxunuşu ayrıca söhbət kontekstində saxlanır. Adla tapılan quizdən Q17 → Q18 keçidi aktiv redaktə hədəfini dəyişmir. Eyni adlı nəticə olduqda seçim tələb olunur. Draft və yayımlanmış versiya ayrıca yoxlanır. Yayımlanmış versiya yoxdursa drafta səssiz keçid edilmir.
- [x] Lokal oxunuşlar AI yaddaş növbəsini artırmır. Avtomatik tarixçə və xülasə üçün lokal sual mətnləri ötürülmür. Müəllimin açıq seçdiyi mesajlarla yeni AI tapşırığı ayrıca əməliyyatdır. Firebase, Neon və fayl oxunuşlarının infrastruktur xərci ola bilər.
- [x] AI Studio və köməkçi panel diaqramları icazəli URL-lərlə göstərir. Sessiyada URL əvəzinə identifikatorlar saxlanır. Chat üçün son 30 diaqramlı oxunuşun əlaqəsi qorunur. Şəklə əlaqəli hüquqlar dəyişərsə təsvir əlçatan olmaya bilər.
- [x] Router v2 promptu mənbə, şəkil və PDF qaydalarını ayırır. Çıxış yalnız icazəli JSON formasında qəbul olunur. Sənəd üçün seçilmiş səhifələr ilkin nömrələrini saxlayır. PDF və PNG mənbələri sahiblik və SHA-256 yoxlamasından keçir.
- [x] 60 suallıq sintetik redaktə üç 20-lik hissədə yoxlanıb. Mətn uzandıqda hissələrin sayı arta bilər. 61 sual və köhnə versiya model çağırışından əvvəl dayandırılır. Bir neçə hissəyə bölünmüş redaktə toplu yerdəyişmə, əlavə və silməni dəstəkləmir.
- [x] Linked Work sənədləri, batch işlərini və quiz importlarını saxlayır. Ayrı problem yaratma və ümumi söhbət siyahıya düşmür. Aktiv link dəyişəndə əvvəlki işlər saxlanır. Xülasə 100 chat işi, 50 tək sənəd, 20 batch, 20 import və 30 quiz ilə məhdudlaşır. Əvvəllər əlaqəsi yazılmamış işlər avtomatik bərpa edilmir. İlk 100-lük sorğu bütün tarixçənin ən son 100 işi olacağına təminat vermir.
- [x] Planşet menyusu genişlənəndə ayrıca sətirdə açılır. Kiçik ekranlarda görünüş və hesab düymələri böyüdülüb. Natamam LaTeX sonrakı abzası udmur.

## 16 dekabr 2026 · Şəkil göndəriləndə MIMO_OUTCOME_UNKNOWN

- [x] **P1 · #83** — `d0d8093` versiyasında `mimoAiHub` şəkil yükləmək üçün `fetchImpl` ötürməyəndə sorğu Mimo-ya çıxmadan dayanırdı. `createExtractionTransport` indi bu halda Node.js-in `globalThis.fetch` funksiyasını istifadə edir. Həqiqi şəbəkə xətasında nəticə yenə qeyri-müəyyən ola bilər.
- [x] **Lokal yoxlama** — Düzəlişdən əvvəl Firebase çağırışına uyğun sınaq xətanı təkrarladı. Düzəlişdən sonra 171 backend testi keçdi. Eyni sorğu identifikatoru ilə yalnız bir yükləmə və bir `qnext_image_direct` icrası başlanır, cavab söhbətdə saxlanılır. Şəbəkə xətasında təkrar yükləmə və əlavə ödənişli çağırış yoxdur. Sınaqlarda xarici xidmətlər imitasiya edilib.
- [x] **Canlı yoxlama** — İstifadəçi `1ac1f80` düzəlişindən sonra `mimoAiHub` funksiyasını yayımladığını və şəklin göndərildiyini təsdiqlədi.
- [ ] AI Studio və üzən köməkçidə PNG/JPEG ilə ayrıca yoxla. Söhbət yenidən açılanda şəkil və cavab qalmalıdır.

## 16 dekabr 2026 · Auto rejimində mesajın gec görünməsi

- [x] **P1 · #4, #6, #96** — AI Studio mesajı və gözləmə göstəricisini `chat.route` cavabından əvvəl söhbətdə göstərir. Mətn sahəsi dərhal boşalır. İlkin görünüş tarixçəyə və quiz mənbələrinə əlavə edilmir. Eyni mesaj ikinci dəfə göstərilmir.
- [x] **Mətnin qorunması** — Uğursuz və ya ləğv edilmiş sorğunun mətni boş sahəyə qaytarılır. Yeni mətn yazılıbsa, o qorunur və əvvəlki mətn ayrıca bərpa oluna bilir. Avtomatik təkrar göndərmə yoxdur.
- **Qəbul sınağı** — `tests/qa/unified-studio.py` brauzerdə `chat.route` cavabını saxlayaraq Enter və göndər düyməsini, gecikməni, təkrar Enter-i, uğurlu cavabı, quiz oxunuşunu, xətaları və ləğvi yoxlayır. Sınaq xarici AI xidmətini çağırmır.

## 16 dekabr 2026 · Gemini keşinin yoxlanması

- #103, #105. Adi suallarda səlahiyyətli kontekst və seçilmiş dialoq yeni sualdan əvvəl ötürülür. Hissəli quiz generasiyasında sabit tapşırıq əvvəlki yerində qalır. Yeni saxlanma xidməti, əlavə model çağırışı və ya pullu keş yaradılmır.
- 169 Functions, 44 Mimo və 3 xərc hesabatı sınağı keçdi. Eyni materialla iki fərqli sualda ortaq başlanğıc 1 144 baytdan 4 752 bayta yüksəldi. Google üzrə faktiki keş istifadəsi və endirim hələ ölçülməyib.
- Quizer sorğu sırasını dəyişir. Workflow və model üzrə keş hesabatını əldə etmək üçün Mimo backend-in bu sənəddə göstərilən versiyası da lazımdır. Təkcə Quizer üçün buraxılış skripti Mimo backend-i yeniləmir. Yeni sxem və workflow nəşri tələb olunmur.

## 16 dekabr 2026 · PDF, menyu və üzən köməkçi

- #7, #12–19, #87. Ümumi iş siyahısı **My activity → Jobs** bölməsindədir. **AI Studio → AI runs** model sorğularını və sənəd emalını göstərir. Əvvəlki keçidlər işləyir. Baş menyunun açıq və ya bağlı olması həmin tabda saxlanılır. Başlıqda əvvəlki Σ və √MathQuiz loqosu bərpa edilib.
- #41–42. 11-ci sual üçün bildirilən `\hline` xətası nümunə ilə təkrarlandı. 35 suallıq XeLaTeX sınağında 11-ci sualın `array` və 12-ci sualın `tabular` cədvəllərindəki qiymətlər PDF-dən geri oxundu. Cədvəldən kənar əmrlərin rədd edilməsi də yoxlandı. Dəyişiklik `mimoQuizPdf` funksiyasına daxildir. Təkcə Hosting yenilənərsə əvvəlki HTTP 400 cavabı qalacaq.
- #56. Üzən köməkçi aktiv sorğunun gedişini göstərir. Stop əməliyyatı mövcud sorğunun identifikatoru ilə işləyir. Pəncərəni bağlamaq sorğunu ləğv etmir. Sonrakı mesaj və fayl əvvəlki cavab üzündən silinmir. Bu sınaqda Firebase cavabları lokal olaraq əvəz edilib.
- Canlı qəbul zamanı orijinal quizin 11-ci sualını, PDF cədvəlini və müəllim hesabı ilə AI runs keçidini yoxlayın. Bu dəyişikliklər üçün deploy edilməyib.

## Son lokal yoxlamalar

- AI Studio lokal serverlə 320, 390 və 1280 px-də keçdi. İş statusu, 1/30 nəticəsi və natamam importdan imtina yoxlanıb.
- 758 tətbiq testi, 167 Functions testi və 19 route üzrə statik yoxlama keçdi. Əvvəlki mərhələdə 10 Firestore emulator sınağı keçmişdi.
- Lokal PostgreSQL-də 9 oxu yaddaş növbəsi yaratmadı. 3 qısa AI növbəsindən sonra xülasə gözlədi, 6 növbədən sonra ilk 4-ü seçildi. Sonrakı uzun mesaj ikinci hissəni aktivləşdirdi.
- 30 yerlik sınaqda 24 təsdiqlənmiş sualdan sonra yalnız 25–30 seçildi. Dörd sorğudan sonra iş bir dəqiqəlik limitə görə gözlədi. Emulatorun saatı irəli çəkildikdə arxa plan işçisi 5-ci hissəni götürdü. Mimo və söhbət yaddaşının cavabları imitasiya edildi. Riyazi dəqiqlik ayrıca yoxlanmalıdır.
- Hissəli generasiya standart olaraq sönülüdür. Aktivləşdirmə üçün həm hub, həm də planlı işçi eyni QUIZER_MIMO_NEXT və QUIZER_MIMO_QUIZ_BATCH parametrlərini tələb edir. Hər ikisi true olmalıdır. Canlı konfiqurasiya dəyişdirilməyib. Aktivləşdirmədən qabaq 30 günlük müddəti və xidmətlərin icazələrini təsdiqləyin.
- Yeni hissəli iş bitəndən 30 gün sonra önizləməyə giriş bağlanır. Arxivləmə müddəti uzatmır. AI runs → Delete preview sualları, hissə qeydlərini və ümumi vəziyyəti silir. Saxlanmış draft, quiz və ayrıca ödəniş uçotu qalır.
- Söhbət silinəndə aktiv generasiya əvvəlcə dayandırılmalıdır. Silinmə sorğusu Neon və Firestore arasında yarımçıq qalarsa, planlı işçi təkrar yoxlayır. Firestore emulatoru realdır. Söhbət yaddaşı və Mimo bu sınaqlarda imitasiya edilib.
- XeLaTeX sınağında 35 sual, Azərbaycan hərfləri, modul, norma, müqayisə işarələri və PNG bir neçə səhifədə yığıldı. Canlı HTTP 400 hələ təsdiqlənməyib.

## Əvvəlki buraxılışın lokal sübutları

| Yoxlama | Nəticə |
|---|---|
| Quizer tətbiqi və Functions | 752 və 149 test keçdi |
| Mimo frontend və backend | 154 və 49 seçilmiş backend testi keçdi. Backend-də Starlette asılılığı üzrə bir köhnəlmə xəbərdarlığı var |
| Workflow | 18 v1 və ayrıca Router v2 sxemi yoxlanıb. 10 yeni router nümunəsi Quizer parserindən keçdi |
| PostgreSQL | Təcrid edilmiş bazada miqrasiyalar, 0027 → 0028 → 0027 → 0028, təkrar sorğu, 9 lokal oxunuş və 3 AI növbəsi yoxlanıb. Router icazəsi, heş, ləğv və uğurlu cavab halları sintetik məlumatla sınaqdan keçib |
| Build və Chromium | 19 route, statik build, 7 runner və 8 müəllif ssenarisi. AI Studio 320, 390 və 1280 px enində simulyasiya edilmiş serverlə Q17, diaqram, Q18, quiz preview və yükləmə əməliyyatlarından keçib |
| PDF | XeLaTeX 35 sintetik sual, Azərbaycan hərfləri və PNG ilə PDF yığdı. Canlı Functions quizinin HTTP 400 hadisəsi açıq qalır |

## Buraxılış ardıcıllığı

1. Quizer revision budağının uzaq repodakı son commit-i ilə işləyin. Əvvəlki Firebase funksiyalarının versiyalarını, Hosting release-ni, Pages pinlərini və Cloud Run trafik bölgüsünü geri dönüş üçün qeyd edin. Qorunan iki quizin draft, publication və mənbə istinadlarını dəyişməyin.
2. Lokal yoxlama üçün Node 22 və yuxarı versiyada aşağıdakı əmrləri repo kökündən icra edin.

```bash
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm test
(cd functions && node --test test/*.test.mjs)
npm run verify:static
# Staging testi ayrıca qovluqda işləyir. Brauzer testləri üçün son paketi yığın.
npm run build
# Lokal brauzer sınaqları üçün Playwright və Chromium tələb olunur.
python3 tests/qa/navigation-assistant.py
python3 tests/qa/additional-routes.py
python3 tests/qa/unified-studio.py
# PDF sınağı üçün XeLaTeX və Poppler tələb olunur.
node tests/qa/compiled-quiz.mjs
```

3. Cloud Shell-də mövcud tam buraxılış aktivdirsə `bash scripts/release/final-patch-cloudshell.sh --plan` işlədin. Bu addım planı yoxlayır. Hər iki backend-in tam buraxılışı ayrıca tələb edilərsə `bash scripts/release/next-cloudshell.sh --plan` istifadə olunur. Eyni buraxılış üçün hər iki apply yolunu işə salmayın. Bu sessiyada canlı plan icra olunmayıb.
4. Canlı dəyişikliklər təsdiqlənəndən sonra yalnız yoxlanmış [chat.route.v2.json](https://github.com/azmath25/mimo-backend/blob/6151a305c880de27076e5c8ca541ffdc362dbd45/design/quizer_next/revisions/chat.route.v2.json) üçün mövcud versiyaları tutuşdurun. V2 yoxdursa onu ayrıca nəşr edin, v1-i saxlayın. V2 artıq varsa və heş fərqlidirsə dayanın. Quizer layihəsinə versiya üzrə run icazəsi verin. Xərc həddi təsdiqlənəndən sonra Mimo üzərindən həmin layihə ilə bir adlandırılmış read sınağı aparın. Lokal parserdən keçən sadə əmr Router v2 sınağı sayılmır.
5. `node scripts/release/check-router.mjs` icra edin. Skript Cloud Run xidmətindəki DB secret istinadını və Quizer layihə açarını proses daxilində oxuyur. Giriş üçün həmin resurslara oxu icazəsi lazımdır. PostgreSQL sorğuları yalnız oxuyur. Layihənin aktiv açarı, sahiblik, sabit v2 heşi, açıq icazə və son 30 tamamlanmış işdə ən az bir düzgün adlandırılmış read cavabı təsdiqlənməlidir. Bu yoxlama yeni model çağırışı etmir. Manual mühit dəyişəni ilə bundan yan keçmək olmur.
6. Firestore indekslərini və Mimo typed flow / document job imkanlarını yoxlayın. Hazır olmayan indekslərin adı və sahələri göstərilir. Targeted patch indeks yaratmır. Yalnız bütün şərtlər ödənib canlı buraxılışa icazə veriləndə seçilmiş planın `--apply` variantını icra edin. Firebase funksiyaları Hosting-dən əvvəl yerləşdirilir. Hosting markerini gözlənilən commit-lə müqayisə edin. Quizer və Mimo Pages ayrıca buraxılır.
7. İlkin qəbulda Functions və Equations quizlərini müəllim və tələbə rolları ilə açın. 17-ci sualı, şəkilləri, cavabın saxlanmasını, səhifə yenilənməsini və submit-dən sonra PDF-i yoxlayın. Sonra adla oxunuş və davam sualını yoxlayın. Real AI sınaqlarında bir şəkil, məhdud PDF, redaktə, review, retry və cancel seçin. Xərc üzrə hədəf 1 USD, bütün qəbul üçün maksimum 5 USD-dir. Faktiki büdcəni əvvəl yoxlayın. Nəticəsi qeyri-müəyyən işi təkrar göndərməyin.
8. Xəta olarsa yeni trafik və növbəti yayımı dayandırın. Əvvəlki uyğun Hosting / Pages versiyasını və funksiya commit-ini bərpa edin. Cloud Run trafiki dəyişibsə əvvəlki sağlam revision-a qaytarın. Əvvəlki workflow pinlərini saxlayın. İdarə olunan geri dönüşdə sualları, növbələri, rezervasiyaları və ledger-i silməyin.

## Master Checklist — 105 bənd

Aşağıda ilkin auditin nömrələri saxlanıb. Statusdakı K kodun mövcudluğunu, Q qismən işi, A açıq işi, V əvvəlki yoxlamanı bildirir. Son sütun bu buraxılış üçün növbəti yoxlamanı göstərir.

| № | İş | Status | Qəbul və ya qalan iş |
|---|---|---|---|
| 1 | UI framework audit | K | 19 HTML girişi yoxlanıb. React komponentləri və mövcud JS modulları frontend/README.md-də göstərilib |
| 2 | Vahid design system | K | Ümumi menyu, 15 səhifə və AI Studio üçün React girişləri var. Əməliyyatlar və bəzi xüsusi panellər mövcud JS modullarında qalır |
| 3 | Ölçü/spacing/font/rəng | K | Yerli DM Sans, əvvəlki rənglər və ortaq ölçülər tətbiq edilib. Fiziki cihazda yoxlama qalır |
| 4 | Button/input/select/textarea | K | Ortaq formalar, axtarış, düymələr, keçidlər və klaviatura ilə idarə olunan tablar əlavə edilib |
| 5 | Dropdown/dialog | Q | Menyu, mövzu seçimi və AI pop-up yoxlanıb. Digər dialoqların cihaz yoxlaması qalır |
| 6 | Spinner/thinking | Q | Auto rejimində mesaj və gözləmə göstəricisi dərhal söhbətdə görünür. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 7 | Jobs/Documents/Chat list | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 8 | Status və notification | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 9 | CSS cleanup | Q | İstifadə olunmayan 7 AI Studio CSS faylı build-dən çıxarıldı. Paket 86 423 bayt kiçildi. Bütün ekranların vizual baxışı qalır. |
| 10 | Responsive | K | Əsas səhifələr 320–1366 px, menyu və köməkçi 12 endə iki mətn ölçüsü ilə yoxlanıb |
| 11 | Profile navigation | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 12 | Home icon və logo ayrı | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 13 | Logo və Quizzes bir yerdə | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 14 | Desktop arrow | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 15 | In-flow horizontal right expansion | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 16 | Mobile left hamburger | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 17 | Logo + Quizzes mobile | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 18 | Linklər single load | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 19 | Teacher/student eyni nav structure | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 20 | SVG icons | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 21 | Action menu trigger yanında | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 22 | Scroll position | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 23 | Yalnız bir menu | K | Ortaq menyu rol üzrə süzülür və sessiya yenilənəndə açıq qalır |
| 24 | Outside click | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 25 | Refresh behavior | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 26 | Rename/Cancel/Archive/Delete icons | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 27 | Red Delete | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 28 | Mobile menus | K | Mobil menyu soldan açılır. Köməkçi düymələri başlığa keçirilib |
| 29 | Deleting feedback | Q | Təsdiqlənmiş silinmələr lokal nüsxədən çıxarılır. 21-ci silinmə bərpa sınağından keçdi. |
| 30 | Archiving/restoring feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 31 | Cancelling feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 32 | Saving feedback | Q | Lokal yazı uğursuz olduqda xəbərdarlıq görünür. Sual nömrəsinə keçid saxlanmamış dəyişiklik yaratmır. |
| 33 | Retrying feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 34 | Generating PDF feedback | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 35 | Double-click lock | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 36 | Yalnız aid item blocked | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 37 | Soft transition | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 38 | Error recovery | Q | Yarımçıq silmə və başqa tabda dəyişmiş təsvir Chromium-da sınaqdan keçdi. AI nəticəsi naməlum qalanda eyni işi yenidən göndərmirik. |
| 39 | Partial refresh | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 40 | Toasts | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 41 | Functions quiz HTTP400 | Q | Windows sətir sonları və 11-ci sualda cədvəl əmri üzrə rədd cavabı lokal düzəldilib. Orijinal Functions və Equations quizlərində canlı yoxlama qalır. |
| 42 | PDF-compatible LaTeX/diagram | K | Modul, norma, müqayisə işarələri və vektorlar əlavə edildi. Məhdud TeX əmrləri və diaqram bağlamaları saxlanılır. |
| 43 | Xətalı problem nömrəsi | K | Kompilyatorun sətir nömrəsi uyğun sual və varianta bağlanır. Xəritəyə düşməyən xətalar üçün ümumi bildiriş göstərilir. |
| 44 | Image/TikZ transport | Q | Sintetik PDF keçib. Hər iki real quiz və compiler cavabı yoxlanmalıdır |
| 45 | Bütün preview items | K | Sintetik PDF keçib. Hər iki real quiz və compiler cavabı yoxlanmalıdır |
| 46 | Detailed errors | K | 400 və 422 cavabları imitasiya edildi. 2-ci sualın B variantı düzgün tapıldı. Kompilyatorun daxili jurnalı qaytarılmadı. |
| 47 | Mimo PDF download | Q | Müəllim draftı və təqdim edilmiş şəxsi cəhd üçün ayrı PDF yolları var. Canlı compiler sınağı qalır. |
| 48 | Quiz speed | Q | [Lokal ölçmələr](QUIZER_SPEED_AUDIT_2026-12-16.md) tamamlandı. Real ilk açılış və davam etdirmə qalır |
| 49 | Prefetch next question | K | Sərbəst keçid və geri keçid qadağası lokal sınaqdan keçdi. Mobil şəbəkədə yoxlama qalır |
| 50 | Image cache | K | Şəkil paketləri dəyişməyib. Real şəkilli quizdə keş yoxlanmalıdır |
| 51 | API calls | Q | 100 sualda 6 sorğu. Cavab, naviqasiya və draft yazıları əlaqəsiz siyahıları keşdən silmir. Canlı ölçmə qalır. |
| 52 | Auth repetition | Q | Etibarlı profil keşində 0 əlavə getSessionInfo. 31 günlük lokal SDK sınağı keçdi. Canlı sessiya yoxlaması qalır |
| 53 | 18 AI workflows | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 54 | Chat find quiz və edit | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 55 | 60-question draft edit | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 56 | Floating Assistant / AI Studio parity | Q | Gedişat, dayandırma, fokus və mesajın saxlanması lokal brauzerdə yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 57 | Image/PDF attachments | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 58 | LaTeX QC prompts | K | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 59 | Duplicate AI request protection | K | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 60 | AI costs/caps audit | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 61 | Stuck jobs | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 62 | Ordinary Quizer jobs Cancel/Archive/Delete | K | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 63 | Cancel model execution | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 64 | Retry completed stages preserved | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 65 | Handwritten answers | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 66 | Accidental quiz exit | K | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 67 | Mimo typed workflow Studio compatibility | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 68 | Runs/Documents cleanup | V | Əlavə silinmə aparılmayıb |
| 69 | Task Manager / Workflow Manager | Q | Canlı növbə və işçi tutumu |
| 70 | Waiting for review UX | K | Canlı təsdiq və davam |
| 71 | Mimo login/logout | Q | Sessiya testləri keçib. Real login və logout qalır |
| 72 | Mimo budget/cost display | Q | Beş qeyri-müəyyən rezervasiyanın uzlaşdırılması qalır |
| 73 | Mimo shared UI principles | Q | Tam vizual baxış qalır |
| 74 | Minimal code checks | Q | Lokal build və testlər keçib |
| 75 | Changed Firebase functions deploy | V | c8746bf üçün 25 funksiya aktiv idi. Bu branch yayımlanmayıb. |
| 76 | Firebase Hosting / release marker | V | Son müşahidə olunan Firebase Hosting versiyası d0d8093. Düzəlişlər hələ branch-dədir. |
| 77 | Quizer Pages | V | Son müşahidə olunan Pages versiyası 22fb8f4. Main workflow-u 85dd1a6 seçir və d0d8093 Firebase markerini gözləyir. |
| 78 | Mimo frontend Pages | V | Mimo Pages 7d1e92b təsdiqlənmişdi. |
| 79 | Real teacher/student tests | A | İki rol ilə canlı qəbul qalır |
| 80 | Minimum-cost AI acceptance / bugfix | Q | Əvvəlki Router v2 sınağı 1 çağırış, $0.000155. Şəkil, PDF və redaktə qəbulu açıqdır. |
| 81 | Chat quiz LaTeX renderer | K | Natamam LaTeX düzəldilib. Real riyazi məzmunla son baxış |
| 82 | Chat Linked Work right panel | Q | Batch və import əlaqələri əlavə edilib. Tam tarixçənin səhifələnməsi qalır |
| 83 | Image Chat issue | Q | İstifadəçi canlı şəkil göndərilməsini təsdiqlədi. Hər iki interfeysdə tarixçə və ilkin provider xətası üzrə yoxlama qalır. |
| 84 | Quiz retrieval + hybrid Auto | Q | Router v2 yayımlanmışdı. Yeni lokal marşrutların real hesablarla qəbulu qalır. |
| 85 | Document Input + Results + page selection | K | Seçilmiş səhifələr, sahiblik və heş testləri keçib. Canlı retry və original preview qalır |
| 86 | Linked Work yalnız quiz/document | Q | Quiz və sənəd filtri yenilənib. Köhnə əlaqəsiz işlər bərpa edilməyib |
| 87 | Bütün logo/icon/button redesign | Q | Σ loqosu saxlanıb. Yeni ikonlar, kartlar və mövzu illüstrasiyaları tətbiq edilib. Xüsusi səhifələrdə köhnə ikonlar da qalır |
| 88 | Domain almaq və bağlamaq | A | Domain seçimi, alış və DNS ayrıca qərardır |
| 89 | Chat quiz output recovery checker | K | Son etibarlı `\end{problem}` sərhədinə qədər ciddi parser yoxlaması ilə bərpa; yarımçıq nəticə işarələnir, original saxlanılır, import təsdiq tələb edir. 30/24 suallıq sintetik test keçib; canlı MathJax və generation testi qalır. |
| 90 | Request Understanding / Task Planner | Q | İpucu, aydın tənlik, salamlaşma və konkret redaktələr lokal seçilir. Qeyri-müəyyən sorğular Router-ə ötürülür. |
| 91 | Quiz Topic Distribution Planner | Q | Azərbaycan və ingilis dillərində dəstəklənən sorğular üçün mövzu, tip və çətinlik üzrə bölgü təsdiqə çıxır. Sərbəst ifadələrin hamısı tanınmır. |
| 92 | Batch-based Quiz Generation | K | Təsdiqdən sonra hər hissə üçün ən çox 6 sual Mimo adapterinə ötürülür. İcra standart olaraq sönülüdür. Canlı sınaq gözlənilir. |
| 93 | Duplicate Question Checker | Q | Normallaşdırılmış sual mətnləri yoxlanır. Eyni mətnli fərqli variantlara müəllim baxır. Semantik yaxınlıq açıqdır. |
| 94 | Question Count Checker / Missing Question Recovery | K | Arxa plan işçisi 24/30-dan yalnız 25–30-cu suallarla davam etdi. Emulator və imitasiya edilmiş Mimo ilə yoxlanıb. |
| 95 | Incremental Artifact Storage / Final Merge | K | 30 reviziya yığıldı. 30 günlük müddət, ayrıca silinmə, yarımçıq işin baxışı, korlanmış qeyd və gecikən cavab yoxlanıb. Canlı qəbul qalır. |
| 96 | General Chat + Auto unification | K | Studio və üzən köməkçidə Auto əsas rejimdir. chat.general, qısa əmrlər və köhnə söhbətlər saxlanılır. |
| 97 | Real Task Progress / Plan details | K | Müəllim bölgünü, çağırış sayını və xərc həddini əvvəlcədən görür. Gedişat serverdə qəbul edilən sualları göstərir. |
| 98 | Final Request Fulfillment Checker | Q | Say, təkrar, sintaksis, cavab strukturu və tip üzrə yoxlamalar var. Mövzu və çətinliyin mənası, riyazi doğruluq insan baxışı tələb edir. |
| 99 | Context Manager / Efficient Transfer Routing | Q | Məcburi mətn bütöv qalır. Rejimə görə tarixçə və xülasə azalır. Uzun dialoq üçün əlavə mənbə seçimi qalır. |
| 100 | Versioned Quiz Artifact / Stable Question References | Q | Draftın baza versiyası, sahələri və sual sırası lokal nüsxədə saxlanır. Üst-üstə düşən redaktələr avtomatik tətbiq olunmur. |
| 101 | Targeted Quiz Patches | Q | Q29 lokal seçilir, seçimlər ləqəblə gedir. Bal dəyişməsi modelsizdir. Təsdiqdən əvvəl dəyişiklik və seçilmiş suallarda təkrar xəbərdarlığı göstərilir. Bütün bank üzrə yoxlama yoxdur. |
| 102 | Layered Memory and Context Compaction | Q | Xülasə üçün ölçü və istifadə həddi əlavə edilib. Lokal quiz oxunuşu AI xülasəsi yaratmır. Uzun dialoq üzrə keyfiyyət sınağı qalır. |
| 103 | Prompt Budget / Caching / Output Reservation | Q | Sabit kontekst əvvəldədir. Keş istifadəsi və təxmini qənaət ayrıca hesablanır. Model üzrə çıxış ehtiyatı qalır. |
| 104 | Workflow Context Handoff | Q | Status 15, 30 və 60 saniyəlik fasilələrlə yenidən yoxlanır. İcra identifikatoru uyğun gəlməzsə iş dayanır. Ödənişin uzlaşdırılması qalır. |
| 105 | Context Efficiency Acceptance | Q | Q29, 24/30 bərpa və xərc qeydlərinin tutuşdurulması sintetik sınaqdan keçdi. Canlı token, vaxt və xərc fərqi ölçülməyib. |
