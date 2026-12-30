// What the app knows about languages, mostly those of India. Used in the browser too, so nothing here touches files or keys.
import type { Delivery } from "./types";

const english = new Intl.DisplayNames("en", { type: "language" });
export const languageName = (code: string) => { try { return english.of(code) ?? code; } catch { return code; } };

const KNOWN = "en hi bn mr te ta gu ur kn ml or pa as ne sd ks sa ar bg zh hr cs da nl fil fi fr de el he hu id it ja ko ms no fa pl pt ro ru sk es sv th tr uk vi".split(" ");
/** The code for what someone typed under Language, such as "Hindi", "हिन्दी" or "Hinglish". */
export function codeFor(typed: string): string | null {
  const said = plain(typed);
  if (/hinglish/.test(said) || /हिंदी/.test(said)) return "hi";
  const own = (c: string) => { const name = plain(new Intl.DisplayNames(c, { type: "language" }).of(c) ?? ""); return name.length > 2 && name !== c && said.includes(name); };
  return KNOWN.find((c) => said.includes(languageName(c).toLowerCase())) ?? KNOWN.find(own) ?? null;
}
const plain = (s: string) => s.normalize("NFC").toLowerCase();

/** Each script with the languages written in it, the usual one first. */
const SCRIPTS: [RegExp, string[]][] = [
  [/\p{Script=Devanagari}/gu, ["hi", "mr", "ne", "sa", "ks", "sd"]], [/\p{Script=Bengali}/gu, ["bn", "as"]], [/\p{Script=Gurmukhi}/gu, ["pa"]], [/\p{Script=Gujarati}/gu, ["gu"]],
  [/\p{Script=Oriya}/gu, ["or"]], [/\p{Script=Tamil}/gu, ["ta"]], [/\p{Script=Telugu}/gu, ["te"]], [/\p{Script=Kannada}/gu, ["kn"]], [/\p{Script=Malayalam}/gu, ["ml"]],
  [/\p{Script=Arabic}/gu, ["ur", "ar", "fa", "sd", "ks"]],
];
/** Letters and words that only one of the languages sharing a script uses. */
const TELLS: [RegExp, string][] = [[/ळ|(?<!\p{L})(?:आहे|आणि|नाही|म्हणजे)(?![\p{L}\p{M}])/u, "mr"], [/[ৰৱ]/u, "as"], [/[ٹڈڑںہھے]/u, "ur"]];

/** The language of a text, where its letters give it away. `usual` settles it for scripts that several languages share. Null for Latin letters, Hinglish included. */
export function languageIn(text: string, usual: string | null = null): string | null {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  for (const [script, codes] of SCRIPTS) {
    if ((text.match(script)?.length ?? 0) * 3 < letters || !letters || !text.match(script)) continue;
    if (usual && codes.includes(usual)) return usual;
    const tell = TELLS.find(([r, c]) => codes.includes(c) && r.test(text))?.[1];
    // Arabic letters without the Urdu ones could be Arabic, Persian or more.
    return tell ?? (codes[0] === "ur" ? null : codes[0]);
  }
  return null;
}
const scriptOf = (code: string) => SCRIPTS.find(([, codes]) => codes.includes(code));

interface Speaker { locale: string; languages?: string[] }
export const spokenBy = (v: Speaker) => [...new Set([v.locale.split("_")[0], ...(v.languages ?? [])])];
export const speaks = (v: Speaker, code: string | null) => !!code && spokenBy(v).includes(code);
/** Whether a macOS voice can pronounce these letters at all. An English one stays silent on Hindi. */
export const canRead = (v: Speaker, code: string | null) => !code || spokenBy(v).some((c) => c === code || scriptOf(c) === scriptOf(code) && !!scriptOf(c));

/** Letters that are written with marks above and below, so lines of them need more room. */
export const tall = (text: string) => /[\u0600-\u06ff\u0900-\u0dff]/.test(text);
export const rightToLeft = (text: string) => /[\u0590-\u08ff]/.test(text);

// ---- Words that guide a script. The dot under letters like ज़ is often left out, so it never matters.
const DOTS = "\u093c\u09bc\u0a3c";
const words = (list: string) => list.trim().normalize("NFC").replace(new RegExp(`[${DOTS}]`, "g"), "").replace(/[\u0915-\u0939\u0995-\u09b9\u0a15-\u0a39]/g, `$&[${DOTS}]?`).split(/\s*[|\n]\s*/).filter(Boolean).sort((a, b) => b.length - a.length).join("|");

/** Openers that end in a colon but are part of the sentence, like "Remember:". */
export const LEADS = words(`
याद रखें|याद रखिए|याद रखो|याद रहे|ध्यान दें|ध्यान दीजिए|ध्यान रहे|नोट|तथ्य|रोचक तथ्य|मजेदार तथ्य|मज़ेदार बात|क्या आप जानते हैं|सवाल|प्रश्न|जवाब|उत्तर|उदाहरण|उदाहरण के लिए|मिसाल|नतीजा|परिणाम|चेतावनी|सावधान|कारण|वजह|सच|सच्चाई|सच यह है|हकीकत|असलियत|झूठ|मिथक|भ्रम|राज|रहस्य|समस्या|समाधान|हल|टिप|सलाह|सबक|नियम|मतलब|यानी|अर्थात|लेकिन|पर|मगर|और|तो|इसलिए|क्योंकि|अब|आज|सोचिए|सोचो|सोचें|कल्पना कीजिए|कल्पना करें|सुनिए|सुनो|सुनें|देखिए|देखो|देखें|रुकिए|रुको|पहला|दूसरा|तीसरा|पहली बात|दूसरी बात|तीसरी बात|आखिरी बात|आखिर में|अंत में|संक्षेप में|चरण|कदम|बोनस
yaad rakhein|yaad rakhen|yaad rakhiye|yaad rakho|dhyan dein|dhyan do|sawaal|sawal|jawab|jawaab|sach|matlab|yaani|lekin|magar|aur|toh|socho|sochiye|suno|suniye|dekho|dekhiye|ruko|rukiye|udaharan|natija|raaz|kaaran|wajah
लक्षात ठेवा|लक्ष द्या|उदाहरणार्थ|सत्य|पण|आणि|म्हणजे|विचार करा|कल्पना करा|ऐका|पाहा|बघा|थांबा|निष्कर्ष
মনে রাখবেন|মনে রাখুন|মনে রেখো|মনে রাখো|খেয়াল করুন|প্রশ্ন|উত্তর|উদাহরণ|যেমন|সত্য|সত্যি|কারণ|কিন্তু|আর|এবং|মানে|অর্থাৎ|ভাবুন|ভাবো|কল্পনা করুন|শুনুন|শোনো|দেখুন|দেখো|তথ্য|মজার তথ্য|সতর্কতা|সমস্যা|সমাধান|ফলাফল|রহস্য|প্রথম|দ্বিতীয়|তৃতীয়
યાદ રાખો|યાદ રાખજો|ધ્યાન આપો|પ્રશ્ન|સવાલ|જવાબ|ઉદાહરણ|ઉદાહરણ તરીકે|સત્ય|સાચું|કારણ|પણ|અને|એટલે|એટલે કે|વિચારો|કલ્પના કરો|સાંભળો|જુઓ|તથ્ય|રસપ્રદ તથ્ય|સમસ્યા|ઉકેલ|પરિણામ|રહસ્ય
ਯਾਦ ਰੱਖੋ|ਧਿਆਨ ਦਿਓ|ਸਵਾਲ|ਜਵਾਬ|ਉਦਾਹਰਨ|ਉਦਾਹਰਣ|ਸੱਚ|ਕਾਰਨ|ਪਰ|ਅਤੇ|ਮਤਲਬ|ਯਾਨੀ|ਸੋਚੋ|ਸੁਣੋ|ਦੇਖੋ|ਵੇਖੋ|ਤੱਥ|ਨਤੀਜਾ|ਰਾਜ
நினைவில் கொள்ளுங்கள்|நினைவில் வையுங்கள்|நினைவிருக்கட்டும்|கவனிக்கவும்|கவனியுங்கள்|கேள்வி|பதில்|எடுத்துக்காட்டு|எடுத்துக்காட்டாக|உதாரணம்|உதாரணமாக|உண்மை|காரணம்|ஆனால்|மேலும்|அதாவது|யோசியுங்கள்|கற்பனை செய்யுங்கள்|கேளுங்கள்|பாருங்கள்|குறிப்பு|ரகசியம்|விளைவு
గుర్తుంచుకోండి|గమనించండి|గమనిక|ప్రశ్న|సమాధానం|జవాబు|ఉదాహరణ|ఉదాహరణకు|నిజం|కారణం|కానీ|మరియు|అంటే|ఆలోచించండి|ఊహించండి|వినండి|చూడండి|వాస్తవం|రహస్యం|ఫలితం
ನೆನಪಿಡಿ|ಗಮನಿಸಿ|ಪ್ರಶ್ನೆ|ಉತ್ತರ|ಉದಾಹರಣೆ|ಉದಾಹರಣೆಗೆ|ಸತ್ಯ|ಕಾರಣ|ಆದರೆ|ಮತ್ತು|ಅಂದರೆ|ಯೋಚಿಸಿ|ಊಹಿಸಿ|ಕೇಳಿ|ನೋಡಿ|ರಹಸ್ಯ|ಫಲಿತಾಂಶ
ഓർക്കുക|ഓർക്കൂ|ശ്രദ്ധിക്കുക|ശ്രദ്ധിക്കൂ|ചോദ്യം|ഉത്തരം|ഉദാഹരണം|ഉദാഹരണത്തിന്|സത്യം|കാരണം|പക്ഷേ|എന്നാൽ|അതായത്|ചിന്തിക്കൂ|സങ്കൽപ്പിക്കൂ|കേൾക്കൂ|നോക്കൂ|രഹസ്യം|ഫലം
ମନେ ରଖନ୍ତୁ|ଧ୍ୟାନ ଦିଅନ୍ତୁ|ପ୍ରଶ୍ନ|ଉତ୍ତର|ଉଦାହରଣ|ସତ୍ୟ|କାରଣ|କିନ୍ତୁ|ଏବଂ|ଅର୍ଥାତ|ଶୁଣନ୍ତୁ|ଦେଖନ୍ତୁ
یاد رکھیں|یاد رکھو|دھیان دیں|سوال|جواب|مثال|مثال کے طور پر|مثلاً|سچ|وجہ|لیکن|مگر|اور|یعنی|مطلب|سوچیں|سوچو|سنیں|سنو|دیکھیں|دیکھو|حقیقت|نتیجہ|راز|مسئلہ|حل`);

export const NARRATORS = words(`कथावाचक|वाचक|सूत्रधार|नैरेटर|नरेटर|वॉइस ओवर|वॉइसओवर|वॉयस ओवर|वॉयसओवर|निवेदक|কথক|বর্ণনাকারী|ভাষ্যকার|વાર્તાકાર|કથાકાર|સૂત્રધાર|નેરેટર|ਕਥਾਵਾਚਕ|ਸੂਤਰਧਾਰ|கதைசொல்லி|கதை சொல்பவர்|வர்ணனையாளர்|కథకుడు|వ్యాఖ్యాత|కథకురాలు|ನಿರೂಪಕ|ನಿರೂಪಕಿ|ಕಥೆಗಾರ|കഥാകാരൻ|ആഖ്യാതാവ്|വിവരണം|କଥକ|ସୂତ୍ରଧର|راوی|صداکار`);
/** Parts of a script that only name a section. */
export const SECTIONS = words(`हुक|परिचय|शुरुआत|मुख्य भाग|निष्कर्ष|समापन|अंत|सुरुवात|समारोप|शेवट|ভূমিকা|শুরু|উপসংহার|શરૂઆત|પરિચય|નિષ્કર્ષ|અંત|ਸ਼ੁਰੂਆਤ|ਅੰਤ|ਸਿੱਟਾ|அறிமுகம்|தொடக்கம்|முடிவுரை|పరిచయం|ప్రారంభం|ముగింపు|ಪರಿಚಯ|ಆರಂಭ|ಮುಕ್ತಾಯ|ആമുഖം|തുടക്കം|ഉപസംഹാരം|ଆରମ୍ଭ|ଶେଷ|تعارف|آغاز|اختتام`);
/** What is seen, what is written on the screen, and what is heard besides the voice. */
export const VISUALS = words(`दृश्य|सीन|विजुअल|विज़ुअल्स|वीडियो|चित्र|तस्वीर|कैमरा|स्थान|ठिकाण|দৃশ্য|ভিজ্যুয়াল|ভিডিও|ছবি|ক্যামেরা|স্থান|દૃશ્ય|દ્રશ્ય|વિઝ્યુઅલ|ચિત્ર|વિડિયો|કેમેરા|સ્થળ|ਦ੍ਰਿਸ਼|ਤਸਵੀਰ|ਵੀਡੀਓ|ਕੈਮਰਾ|காட்சி|படம்|கேமரா|வீடியோ|இடம்|దృశ్యం|చిత్రం|కెమెరా|వీడియో|స్థలం|ದೃಶ್ಯ|ಚಿತ್ರ|ಕ್ಯಾಮೆರಾ|ವೀಡಿಯೊ|ಸ್ಥಳ|ദൃശ്യം|ചിത്രം|ക്യാമറ|വീഡിയോ|സ്ഥലം|ଦୃଶ୍ୟ|ଚିତ୍ର|منظر|تصویر|کیمرہ|ویڈیو|مقام`);
export const WRITINGS = words(`स्क्रीन पर|स्क्रीन पर टेक्स्ट|पर्दे पर|टेक्स्ट|शीर्षक|स्क्रीनवर|मथळा|পর্দায়|স্ক্রিনে|শিরোনাম|સ્ક્રીન પર|લખાણ|શીર્ષક|ਸਕ੍ਰੀਨ ਤੇ|ਸਕ੍ਰੀਨ 'ਤੇ|ਸਿਰਲੇਖ|திரையில்|தலைப்பு|తెరపై|స్క్రీన్ పై|శీర్షిక|ಪರದೆಯಲ್ಲಿ|ಪರದೆಯ ಮೇಲೆ|ಶೀರ್ಷಿಕೆ|സ്ക്രീനിൽ|ശീർഷകം|തലക്കെട്ട്|ପରଦାରେ|ଶୀର୍ଷକ|اسکرین پر|عنوان`);
export const SOUNDS = words(`ध्वनि|ध्वनि प्रभाव|साउंड|साउंड इफेक्ट|ध्वनी|শব্দ|সাউন্ড|ધ્વનિ|સાઉન્ડ|ਸਾਊਂਡ|ஒலி|சத்தம்|శబ్దం|సౌండ్|ಶಬ್ದ|ಸೌಂಡ್|സൗണ്ട്|ଧ୍ୱନି|ساؤنڈ|صوتی اثر`);
export const MUSICS = words(`संगीत|म्यूजिक|সঙ্গীত|সংগীত|মিউজিক|સંગીત|મ્યુઝિક|ਸੰਗੀਤ|இசை|సంగీతం|మ్యూజిక్|ಸಂಗೀತ|സംഗീതം|ସଙ୍ଗୀତ|موسیقی|میوزک`);
export const PAUSES = words(`विराम|रुककर|रुकें|ठहराव|मौन|चुप्पी|थांबून|বিরতি|থেমে|વિરામ|અટકીને|ਵਿਰਾਮ|ਰੁਕ ਕੇ|இடைவெளி|அமைதி|విరామం|ఆగి|ವಿರಾಮ|ಮೌನ|ഇടവേള|നിശബ്ദത|ବିରାମ|وقفہ|رک کر|خاموشی`);

/** How a line is spoken, by the beginnings of words, because the endings change. */
export const FEELINGS: [RegExp, Delivery][] = ([
  ["whispers", "फुसफुसा|धीरे से|धीमे से|धीमी आवाज|दबी आवाज|कुजबुज|हळू आवाज|ফিসফিস|চুপিচুপি|আস্তে করে|ફુસફુસ|ધીમેથી|ધીમા અવાજ|ਫੁਸਫੁਸ|ਹੌਲੀ ਜਿਹੀ|கிசுகிசு|மெதுவாக|மெல்லிய குரல்|గుసగుస|మెల్లగా|నెమ్మదిగా|ಪಿಸುಗುಟ್ಟ|ಪಿಸುಮಾತ|ಮೆಲ್ಲಗೆ|മന്ത്രിച്ച|മന്ത്രിക്ക|പതുക്കെ|ଫୁସଫୁସ|ଧୀରେ|سرگوشی|آہستہ سے|\\bphusphus|\\bfusfus|\\bdheere se"],
  ["shouting", "चिल्ला|चीख|गुस्स|क्रोध|जोर से|ओरड|रागाव|रागाने|চিৎকার|চেঁচি|রাগ|রেগে|জোরে|ગુસ્સ|ચીસ|બૂમ|જોરથી|ਗੁੱਸ|ਚੀਕ|ਜ਼ੋਰ ਨਾਲ|கத்த|கோப|சத்தமாக|అరుస్తూ|అరిచ|కోప|గట్టిగా|ಕೂಗ|ಕಿರುಚ|ಕೋಪ|ಜೋರಾಗಿ|അലറ|ദേഷ്യ|കോപ|ഉച്ചത്തിൽ|ଚିତ୍କାର|ରାଗ|غصے|غصہ|چیخ|چلا کر|چلاتے|زور سے|\\bgusse|\\bchilla|\\bzor se"],
  ["excited", "उत्साह|जोश|खुश|प्रसन्न|आनंद|रोमांच|উত্তেজ|উৎসাহ|উচ্ছ্বাস|খুশি|আনন্দ|ઉત્સાહ|ખુશ|આનંદ|ਉਤਸ਼ਾਹ|ਖੁਸ਼|ਜੋਸ਼|உற்சாக|மகிழ்ச்சி|மகிழ்ந்|ఉత్సాహ|సంతోష|ఆనంద|ಉತ್ಸಾಹ|ಸಂತೋಷ|ಖುಷಿ|ಆನಂದ|ആവേശ|ഉത്സാഹ|സന്തോഷ|ଉତ୍ସାହ|ଖୁସି|ଆନନ୍ଦ|پرجوش|جوش|خوش|\\bkhush|\\butsah|\\bjosh se"],
  ["curious", "जिज्ञास|उत्सुक|हैरान|हैरत|आश्चर्य|असमंजस|अचरज|कुतूहल|गोंधळ|কৌতূহল|অবাক|বিস্ম|বিভ্রান্ত|જિજ્ઞાસ|ઉત્સુક|આશ્ચર્ય|નવાઈ|ਉਤਸੁਕ|ਹੈਰਾਨ|ஆர்வ|ஆச்சரிய|ஆச்சர்ய|குழப்ப|வியப்ப|ఆసక్తి|ఆశ్చర్య|కుతూహల|అయోమయ|ಕುತೂಹಲ|ಆಶ್ಚರ್ಯ|ಗೊಂದಲ|ആകാംക്ഷ|ജിജ്ഞാസ|അത്ഭുത|ആശയക്കുഴ|ଉତ୍ସୁକ|ଆଶ୍ଚର୍ଯ୍ୟ|حیران|حیرت|تجسس|متجسس|\\bhairan|\\bhairat"],
  ["sarcastic", "व्यंग्य|व्यंग|ताना मार|तंज|उपरोध|कटाक्ष|ব্যঙ্গ|বিদ্রূপ|વ્યંગ|કટાક્ષ|ਵਿਅੰਗ|ਤਾਅਨ|கிண்டல|நக்கல|வஞ்சப்புகழ்|వ్యంగ్య|వెటకార|ಯಂಗ್ಯ|പരിഹാസ|ପରିହାସ|ବ୍ୟଙ୍ଗ|طنز|\\btaana|\\bvyang"],
  ["laughs", "हँस|हंसते|हंसती|हंसकर|हसत|हसून|ठहाक|खिलखिला|হাসতে|হেসে|হাসি|હસતા|હસતી|હસીને|ਹੱਸ|சிரி|నవ్వు|నవ్వి|ನಗುತ್ತ|ನಕ್ಕು|ചിരി|ହସି|ହସୁ|ہنس|قہقہ|\\bhanste|\\bhansti|\\bhans ?kar"],
  ["sighs", "आह भर|आहें भर|ठंडी साँस|ठंडी सांस|गहरी साँस|गहरी सांस|थक|सुस्कार|দীর্ঘশ্বাস|ক্লান্ত|નિસાસ|થાકે|થાકી|ਹਉਕਾ|ਥੱਕ|பெருமூச்ச|சோர்வ|களைப்ப|నిట్టూర్|అలసి|అలసట|ನಿಟ್ಟುಸಿರ|ದಣಿ|നെടുവീർപ്പ|ക്ഷീണ|ଦୀର୍ଘଶ୍ୱାସ|آہ بھر|تھک|\\bthak"],
  ["crying", "रोते|रोती|रोता|रोकर|दुखी|दुःख|दु:ख|उदास|आँसू|आंसू|रडत|रडून|কাঁদ|কান্না|দুঃখ|বিষণ্ণ|રડતા|રડતી|રડીને|દુઃખ|દુખી|ઉદાસ|ਰੋਂਦ|ਰੋ ਕੇ|ਉਦਾਸ|ਦੁਖੀ|அழுத|அழுகை|சோக|வருத்த|ఏడుస్తూ|ఏడ్చ|బాధ|విచార|దుఃఖ|ಅಳುತ್ತ|ದುಃಖ|കരഞ്ഞ|കരയ|സങ്കട|ദുഃഖ|କାନ୍ଦ|ଦୁଃଖ|روتے|روتی|رو کر|اداس|آنسو|غمگین|\\brote hu|\\broti hu|\\bro kar|\\budaas|\\bdukhi"],
  ["mischievously", "शरारत|नटखट|चालाकी|खोडकर|मिश्किल|দুষ্টু|দুষ্টুমি|તોફાની|મસ્તી|શરારત|ਸ਼ਰਾਰਤ|குறும்ப|కొంటె|చిలిపి|ತುಂಟ|കുസൃതി|ଦୁଷ୍ଟ|شرارت|\\bshararat"],
] as [Delivery, string][]).map(([how, list]) => [new RegExp(words(list), "iu"), how]);
