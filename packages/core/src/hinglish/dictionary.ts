// kinoedits roman.py dictionaries, in lookup order. Underscores represent spaces.
const hindi = `
हफते=hafte रोज़=roz रोज़ाना=rozaana प्रतिशत=pratishat रूपये=rupaye रूपए=rupaye सिर्व=sirf
नहीं=nahi नही=nahi है=hai हैं=hain हैँ=hain हूँ=hoon हो=ho था=tha थी=thi थे=the थीं=thi
क्या=kya क्यों=kyun क्यूँ=kyun क्यो=kyun क्योंकि=kyunki क्यूंकि=kyunki क्योंकी=kyunki क्यूँकी=kyunki
मैं=main में=mein मे=mein मुझे=mujhe मुझको=mujhko मुझसे=mujhse मुझपे=mujhpe मेरा=mera मेरी=meri मेरे=mere
मेरेको=mereko मेरको=mereko तेरेको=tereko उसको=usko इसको=isko
आप=aap आपका=aapka आपकी=aapki आपके=aapke आपको=aapko आपने=aapne आपसे=aapse आपमें=aapmein
हम=hum हमें=humein हमे=humein हमको=humko हमने=humne हमसे=humse हमारा=hamara हमारी=hamari हमारे=hamare
तुम=tum तुम्हें=tumhe तुमको=tumko तुमने=tumne तुमसे=tumse तुम्हारा=tumhara तुम्हारी=tumhari तुम्हारे=tumhare
तू=tu तुझे=tujhe तेरा=tera तेरी=teri तेरे=tere
वो=wo वह=wo वे=wo ये=ye यह=ye यही=yahi वही=wahi यहीं=yahin वहीं=wahin
उस=us इस=is उसे=use इसे=ise उसने=usne इसने=isne उसका=uska उसकी=uski उसके=uske इसका=iska इसकी=iski इसके=iske
उनका=unka उनकी=unki उनके=unke इनका=inka इनकी=inki इनके=inke उन्हें=unhe इन्हें=inhe उनको=unko इनको=inko
उन्होंने=unhone इन्होंने=inhone उससे=usse इससे=isse उनसे=unse इनसे=inse उसमें=usmein इसमें=ismein उनमें=unmein
उसपे=uspe इसपे=ispe उसपर=uspar इसपर=ispar उन=un इन=in
यहाँ=yahan वहाँ=wahan कहाँ=kahan जहाँ=jahan यहा=yahan वहा=wahan कहा=kaha
बहुत=bahut बहोत=bahut बहुथ=bahut अच्छा=accha अच्छी=acchi अच्छे=acche अच्छाई=acchai ठीक=theek
मतलब=matlab लेकिन=lekin पर=par फिर=phir फ़िर=phir अभी=abhi आभी=abhi कभी=kabhi सभी=sabhi तभी=tabhi जभी=jabhi
सब=sab सबको=sabko सबसे=sabse सबका=sabka कुछ=kuch कोई=koi कोइ=koi कोही=koi किसी=kisi किसको=kisko किसका=kiska किसने=kisne
कैसे=kaise कैसा=kaisa कैसी=kaisi कौन=kaun कौनसा=kaunsa कौनसी=kaunsi
जब=jab तब=tab अगर=agar तो=to भी=bhi ही=hi ना=na न=na को=ko का=ka की=ki के=ke कि=ki से=se पे=pe
और=aur या=ya ओर=or तक=tak
होगा=hoga होगी=hogi होंगे=honge होगे=hoge होता=hota होती=hoti होते=hote हुआ=hua हुई=hui हुए=hue होना=hona होने=hone
रहा=raha रही=rahi रहे=rahe रहता=rehta रहती=rehti रहते=rehte रहना=rehna रह=reh
करना=karna करने=karne करनी=karni करते=karte करता=karta करती=karti किया=kiya किये=kiye किए=kiye कर=kar करो=karo
करके=karke करेंगे=karenge करेगा=karega करेगी=karegi करोगे=karoge करूँ=karoon करें=karein करूँगा=karunga करूंगा=karunga
गया=gaya गयी=gayi गई=gayi गए=gaye गये=gaye
दिया=diya दी=di दिए=diye दिये=diye लिया=liya ली=li लिए=liye लिये=liye
देखो=dekho देख=dekh देखा=dekha देखते=dekhte देखना=dekhna देखने=dekhne
सोचो=socho सोच=soch सोचा=socha सोचते=sochte सोचना=sochna
समझो=samjho समझ=samajh समझा=samjha समझते=samajhte समझना=samajhna
बोलो=bolo बोला=bola बोल=bol बोलता=bolta बोलती=bolti बोलते=bolte बोलेंगे=bolenge बोलोगे=bologe बोलना=bolna
चलो=chalo चल=chal चला=chala चलता=chalta
बताओ=batao बता=bata बताता=batata बताया=bataya बताना=batana बताऊँ=bataun
दिन=din साल=saal घंटा=ghanta घंटे=ghante महीना=mahina महीने=mahine हफ्ता=hafta हफ्ते=hafte
पैसा=paisa पैसे=paise लोग=log लोगों=logon लोगो=logon
काम=kaam वक्त=waqt ज़िंदगी=zindagi दुनिया=duniya सच=sach खुद=khud
अपना=apna अपने=apne अपनी=apni
जैसे=jaise वैसे=waise जैसा=jaisa वैसा=waisa जैसी=jaisi ऐसा=aisa ऐसे=aise ऐसी=aisi
उतना=utna उतने=utne जितना=jitna जितने=jitne इतना=itna इतने=itne इतनी=itni कितना=kitna कितनी=kitni कितने=kitne
सिर्फ=sirf ज्यादा=zyada जादा=zyada ज्यादातर=zyadatar कम=kam
पहले=pehle पहला=pehla पहली=pehli बाद=baad साथ=saath
वाला=wala वाले=wale वाली=wali वालों=walon
बड़ा=bada बड़े=bade बड़ी=badi छोटा=chhota छोटे=chhote छोटी=chhoti
नया=naya नये=naye नए=naye नई=nayi नयी=nayi पुराना=purana पुराने=purane पुरानी=purani
हाँ=haan जी=ji
एक=ek दो=do तीन=teen चार=chaar पांच=paanch छह=chhe सात=saat आठ=aath नौ=nau दस=das बीस=bees सौ=sau
हज़ार=hazaar लाख=lakh करोड़=crore पंद्रह=pandrah पंद्रा=pandra बारह=barah बारा=baara
बात=baat बातें=baatein चीज़=cheez चीज़ें=cheezein चीज़ों=cheezon
आज=aaj कल=kal परसों=parson अब=ab यार=yaar भाई=bhai दोस्त=dost घर=ghar
बच्चे=bacche बच्चा=baccha बच्चों=bacchon लड़का=ladka लड़की=ladki लड़के=ladke मम्मी=mummy पापा=papa
जाना=jaana जाता=jaata जाती=jaati जाते=jaate जाएगा=jayega जायेगा=jayega जाएंगे=jayenge जाओ=jao जा=ja जाके=jaake जाकर=jaakar
आना=aana आनी=aani आता=aata आती=aati आते=aate आया=aaya आई=aayi आए=aaye आ=aa आके=aake आकर=aakar आओ=aao
लेना=lena लेता=leta लेते=lete लेती=leti लेकर=lekar लेके=leke ले=le लो=lo लेगा=lega
देना=dena देता=deta देती=deti देते=dete दे=de देगा=dega
मिलता=milta मिलती=milti मिलते=milte मिल=mil मिला=mila मिली=mili मिलेगा=milega
पता=pata चाहिए=chahiye चाहिये=chahiye चाहता=chahta चाहते=chahte चाहती=chahti
सकता=sakta सकती=sakti सकते=sakte सकें=sakein
पड़ता=padta पड़ती=padti पड़ते=padte पड़ेगा=padega पड़=pad पढ़=padh पढ़ा=padha पढ़ो=padho पढ़ना=padhna पढ़ाई=padhai
लगता=lagta लगा=laga लगी=lagi लगे=lage लगते=lagte लिखा=likha लिखो=likho
सही=sahi गलत=galat मुश्किल=mushkil आसान=aasaan ज़रूर=zaroor ज़रूरत=zaroorat बिल्कुल=bilkul बिलकुल=bilkul शायद=shayad
मत=mat बस=bas चाहे=chahe वरना=warna इसलिए=isliye इसलिये=isliye उल्टा=ulta सीधा=seedha
थोड़ा=thoda थोड़ी=thodi थोड़े=thode पूरा=poora पूरी=poori पूरे=poore हर=har कई=kai कहीं=kahin
यानी=yaani यानि=yaani असल=asal असली=asli तरह=tarah तरीका=tareeka तरीके=tareeke सवाल=sawaal जवाब=jawaab
फायदा=fayda नुकसान=nuksaan दिमाग=dimaag इंसान=insaan
ख़त्म=khatam खतम=khatam शुरू=shuru शुरु=shuru खाना=khaana खाने=khane
कपड़े=kapde कपड़ा=kapda हाथ=haath हाथों=haathon बार=baar
कहना=kehna कहते=kehte कहता=kehta कह=keh कहो=kaho पहना=pehna पहन=pehen पहनते=pehente
नौकरी=naukri मेहनत=mehnat सीखना=seekhna सीखने=seekhne सीखो=seekho समय=samay
अरे=arre चलिए=chaliye देखिए=dekhiye सुनो=suno सुन=sun
फलाना=falana ढिमकाना=dhimkana मैंने=maine
लगभग=lagbhag करीब=kareeb अंदर=andar बाहर=bahar ऊपर=upar नीचे=neeche आगे=aage पीछे=peeche बीच=beech पास=paas दूर=door
ताकि=taaki जो=jo जिस=jis जिसे=jise जिसको=jisko जिसका=jiska जिसकी=jiski जिसके=jiske जिन्होंने=jinhone
सारे=saare सारा=saara सारी=saari दोनों=dono खुश=khush दुख=dukh प्यार=pyaar डर=dar दिल=dil ज्ञान=gyaan देश=desh
दिखता=dikhta दिखाओ=dikhao मिलेंगे=milenge बनाना=banana बनाने=banane बना=bana बनाया=banaya बनता=banta बनके=banke
हमेशा=hamesha बेहतर=behtar माँ=maa बाप=baap बहन=behen भैया=bhaiya
सच्चाई=sacchai सोचिए=sochiye बोलिए=boliye कीजिए=kijiye दीजिए=dijiye
जगह=jagah सुबह=subah सुबे=subah शाम=shaam रात=raat
पहुँच=pahunch पहुंचा=pahuncha नीचे=neeche ऊँचा=uncha
आदमी=aadmi औरत=aurat इंसानों=insaanon इंतज़ार=intezaar गाँव=gaon रुपये=rupaye रुपया=rupaya रुपए=rupaye डॉक्टर=doctor
ज़माना=zamaana ज़माने=zamaane मौका=mauka हिसाब=hisaab किताब=kitaab
चाय=chai गाड़ी=gaadi रास्ता=raasta रास्ते=raaste
`;
const whisperFixes = `
खलत=galat गंटे=ghante गंटा=ghanta
`;
const loans = `
जॉब=job जॉब्स=jobs कैलकुलेटर=calculator इन्वेंशन=invention इनवेंशन=invention
टी-शर्ट=T-shirt टी-शिर्ट=T-shirt टीशर्ट=T-shirt टी-शिट=T-shirt टी-शर्ट्स=T-shirts
मैथमेटीशन=mathematician मैथमेटिशियन=mathematician मैथमेटीशियन=mathematician मैथमेटीशियंस=mathematicians मैथमेटिशियंस=mathematicians
स्टार्टअप=startup स्टार्ट-अप=startup स्टार्टअप्स=startups कंपनी=company कम्पनी=company कंपनीज=companies कंपनियां=companies कंपनियों=companies
वीडियो=video विडियो=video वीडियोज=videos वीडियोस=videos इंटरनेट=internet टाइम=time सेव=save
इंटरव्यू=interview इंटरव्यूअर=interviewer वर्कफ्लो=workflow मॉडल=model मॉडल्स=models फ्री=free
अपडेट=update अपडेटेड=updated अपडेट्स=updates न्यूज=news टेक=tech मशीन=machine मशीनें=machines मशीन्स=machines
मिनट=minute मिनिट=minute मिनट्स=minutes मंथ=month मंथ्स=months प्रॉब्लम=problem प्रॉब्लम्स=problems
फोन=phone ऐप=app एप=app ऐप्स=apps यूज=use यूजर=user यूजर्स=users
एग्जाम्पल=example एक्जाम्पल=example एग्ज़ैम्पल=example एग्जांपल=example
सर्कल=circle राइट=right टेलरिंग=tailoring ऑटोमैटिक=automatic ऑटोमेटिक=automatic मैनुअली=manually मैन्युअली=manually
ब्रेक=break नॉलेज=knowledge एफर्ट=effort एफर्ट्स=efforts सेंचुरी=century क्वेश्चन=question क्वेश्चंस=questions
कोफाउंडर=co-founder को-फाउंडर=co-founder फाउंडर=founder फंडेड=funded फंडिंग=funding
एआई=AI एजीआई=AGI जीपीटी=GPT चैटजीपीटी=ChatGPT चैट=chat ओपस=Opus फैबल=Fable क्लॉड=Claude जेमिनी=Gemini
ओपनएआई=OpenAI एंथ्रोपिक=Anthropic एन्थ्रोपिक=Anthropic माइक्रोसॉफ्ट=Microsoft गूगल=Google एप्पल=Apple
यूट्यूब=YouTube इंस्टाग्राम=Instagram फेसबुक=Facebook व्हाट्सएप=WhatsApp व्हाट्सऐप=WhatsApp लिंक्डइन=LinkedIn
स्कोर=score अचीव=achieve बेसिकली=basically ऑब्वियसली=obviously ओब्वियसली=obviously लाइक=like बट=but ओके=okay
प्लीज=please थैंक्यू=thank_you थैंक=thank सॉरी=sorry हेलो=hello हैलो=hello बाय=bye
लैपटॉप=laptop कंप्यूटर=computer कम्प्यूटर=computer सॉफ्टवेयर=software हार्डवेयर=hardware
इंजीनियर=engineer इंजीनियर्स=engineers इंजीनियरिंग=engineering डेवलपर=developer डेवलपर्स=developers
कोड=code कोडिंग=coding प्रोग्रामिंग=programming प्रोग्रामर=programmer डाटा=data डेटा=data वेबसाइट=website
सर्वर=server क्लाउड=cloud टूल=tool टूल्स=tools फीचर=feature फीचर्स=features प्रोडक्ट=product प्रोडक्ट्स=products
बिजनेस=business मार्केट=market मार्केटिंग=marketing सैलरी=salary पैकेज=package ऑफिस=office बॉस=boss
टीम=team मीटिंग=meeting प्रोजेक्ट=project प्रोजेक्ट्स=projects क्लाइंट=client क्लाइंट्स=clients कस्टमर=customer
कॉलेज=college स्कूल=school क्लास=class टीचर=teacher स्टूडेंट=student स्टूडेंट्स=students एग्जाम=exam
रिजल्ट=result करियर=career कैरियर=career स्किल=skill स्किल्स=skills लर्निंग=learning कोर्स=course
एक्सपीरियंस=experience रिज्यूमे=resume नेटवर्क=network इंडस्ट्री=industry इंडस्ट्रीज=industries
टेक्नोलॉजी=technology टेक्नोलोजी=technology साइंस=science रिसर्च=research एक्सपेरिमेंट=experiment
एक्सप्लोर=explore लिमिट=limit लिमिट्स=limits प्लान=plan सब्सक्रिप्शन=subscription सब्सक्राइब=subscribe
चैनल=channel शेयर=share कमेंट=comment कमेंट्स=comments पोस्ट=post रील=reel रील्स=reels कंटेंट=content
क्रिएटर=creator क्रिएटर्स=creators ट्रेंड=trend वायरल=viral एडिट=edit एडिटिंग=editing कैमरा=camera माइक=mic
ऑडियो=audio सेटअप=setup लाइट=light बैकग्राउंड=background स्क्रीन=screen मोबाइल=mobile ऑनलाइन=online
ऑफलाइन=offline ईमेल=email मैसेज=message मेसेज=message मैसेजेस=messages ग्रुप=group पासवर्ड=password अकाउंट=account
बैंक=bank लोन=loan डॉलर=dollar डॉलर्स=dollars मिलियन=million बिलियन=billion परसेंट=percent
टारगेट=target फोकस=focus मोटिवेशन=motivation कॉन्फिडेंस=confidence स्ट्रेस=stress टेंशन=tension
हेल्थ=health जिम=gym डाइट=diet फिट=fit बॉडी=body माइंड=mind माइंडसेट=mindset सिस्टम=system प्रोसेस=process
स्टेप=step स्टेप्स=steps लेवल=level पॉइंट=point पॉइंट्स=points टॉपिक=topic आइडिया=idea आईडिया=idea
स्ट्रेटेजी=strategy रिस्क=risk चांस=chance ऑप्शन=option ऑप्शंस=options डिसीजन=decision सपोर्ट=support
हेल्प=help सर्विस=service क्वालिटी=quality वैल्यू=value प्राइस=price कॉस्ट=cost बजट=budget सेविंग=saving
सेविंग्स=savings इन्वेस्ट=invest इन्वेस्टमेंट=investment स्टॉक=stock क्रिप्टो=crypto फंड=fund इन्वेस्टर=investor
सीईओ=CEO लीडर=leader मैनेजर=manager एम्प्लॉई=employee एम्प्लॉयी=employee एम्प्लॉईज=employees एम्प्लॉयीज=employees
हायर=hire फायर=fire लेऑफ=layoff ले-ऑफ=layoff रिजाइन=resign एग्जिट=exit वॉलंटरी=voluntary वोलंटरी=voluntary
कॉम्पिटिशन=competition फ्यूचर=future ऑटोमेशन=automation रोबोट=robot एजेंट=agent एजेंट्स=agents प्रॉम्प्ट=prompt
चैटबॉट=chatbot हैलुसिनेट=hallucinate लैंग्वेज=language इंग्लिश=English हिंदी=Hindi नंबर=number नंबर्स=numbers
सिंपल=simple सिम्पल=simple ईजी=easy हार्ड=hard फास्ट=fast स्लो=slow बेस्ट=best गुड=good बैड=bad ग्रेट=great
परफेक्ट=perfect एक्चुअली=actually सीरियसली=seriously डेफिनेटली=definitely लिटरली=literally टोटली=totally
ऑलरेडी=already लेटेस्ट=latest न्यू=new नेक्स्ट=next लास्ट=last फर्स्ट=first सेकंड=second थर्ड=third
स्टार्ट=start एंड=end चेक=check टेस्ट=test ट्राई=try वेट=wait स्टॉप=stop कंट्रोल=control पावर=power
ट्रेनिंग=training डिग्री=degree मैथ्स=maths मैथ=math फिजिक्स=physics लाइफ=life फैमिली=family
फ्रेंड=friend फ्रेंड्स=friends पार्टी=party ट्रिप=trip होटल=hotel कार=car बाइक=bike ट्रेन=train
फ्लाइट=flight टिकट=ticket मैच=match गेम=game मूवी=movie सॉन्ग=song म्यूजिक=music फोटो=photo पिक्चर=picture
कंसिडर=consider प्रेफर=prefer सपोज=suppose एडेप्ट=adapt सिचुएशन=situation ह्यूमन=human ह्यूमंस=humans
कैपेबल=capable इंफ्रा=infra कंपेंसेशन=compensation एडवांटेज=advantage एडवांटेजेस=advantages
बेनिफिट=benefit बेनिफिट्स=benefits सॉर्ट=sort वेस्ट=waste मैनुअल=manual इंडिया=India
ऑर्डर=order रेडी=ready मैनेज=manage बेसिक=basic एडवांस=advance एडवांस्ड=advanced
सेटिंग=setting सेटिंग्स=settings वर्जन=version लॉन्च=launch रिलीज=release फाइल=file फाइल्स=files फोल्डर=folder
प्रॉम्प्ट्स=prompts जेनरेट=generate जनरेट=generate इमेज=image इमेजेस=images टेक्स्ट=text वॉयस=voice
प्रोडक्टिविटी=productivity प्रोडक्टिव=productive ट्रेंडिंग=trending ग्रोथ=growth रेवेन्यू=revenue
हैव=have एवरी=every लेट्टेस्ट=latest कालकुलेटर=calculator एक्जामपल=example सो=so
प्रॉफिट=profit लॉस=loss सक्सेस=success सक्सेसफुल=successful फेल=fail फेलियर=failure
सेलरी=salary मिनत=minute वीदियो=video वीदियोज=videos विडियोज=videos पेज=page पेजेस=pages
अलार्म=alarm किचन=kitchen रिकॉर्ड=record रिकॉर्डिंग=recording स्क्रीनशॉट=screenshot
रेंट=rent
कस्टमर्स=customers डिस्काउंट=discount शॉप=shop
हैबिट=habit हैबिट्स=habits
प्रोटीन=protein एक्सरसाइज=exercise
प्रमोशन=promotion
फॉलो=follow
`;

// NFC decomposes most nukta letters but leaves these three composed.
const combined: Record<string, string> = { ऩ: "ऩ", ऱ: "ऱ", ऴ: "ऴ" };

/** Normalize a Devanagari run for parsing, preserving nukta distinctions. */
export function normalizeRun(word: string): string {
  return word
    .normalize("NFC")
    .replace(/[ऩऱऴ]/g, (c) => combined[c]!)
    .replace(/[\u200c\u200d]/g, "");
}

function key(word: string): string {
  return word.replaceAll("़", "").replaceAll("ँ", "ं").replaceAll("ॉ", "ो").replaceAll("ऑ", "ओ");
}

const words = new Map<string, string>();
for (const block of [hindi, whisperFixes, loans]) {
  for (const entry of block.trim().split(/\s+/)) {
    const [dev, roman] = entry.split("=");
    if (!dev || !roman) throw new Error("Invalid Hinglish dictionary entry " + entry);
    const id = key(normalizeRun(dev));
    if (!words.has(id)) words.set(id, roman.replaceAll("_", " "));
  }
}

/** Look up a normalized run, allowing common Whisper spelling variations. */
export function lookup(word: string): string | undefined {
  return words.get(key(word));
}
