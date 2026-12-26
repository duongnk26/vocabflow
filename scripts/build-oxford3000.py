#!/usr/bin/env python3
"""Reproducible builder for src/data/oxford3000.json.

Combines the 1,103 original curated VocabFlow entries (loaded from `git show main:src/data/oxford3000.ts`)
with the remaining official Oxford 3000 headwords, enriched with CEFR levels, POS, IPA,
Vietnamese meanings, and natural example sentences from open-source dictionaries.

Downloaded sources are cached under /tmp/vocabflow_dict_cache (outside the repository).
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = Path('/tmp/vocabflow_dict_cache')
DATA_DIR = REPO_ROOT / 'scripts' / 'data'
OUTPUT_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000.json'

SOURCES = {
    'chenka_oxford_3000_words.txt': 'https://raw.githubusercontent.com/chenka/english-vocabulary-word-list-json/main/oxford_3000_words.txt',
    'tyypgzl_full_word.json': 'https://raw.githubusercontent.com/tyypgzl/Oxford-5000-words/main/full-word.json',
    'skypedia_en_vi.db': 'https://raw.githubusercontent.com/skypediacode/english-vietnamese-dictionary/main/dictionary_en_vi.db',
    'dnizfor_data.json': 'https://raw.githubusercontent.com/dnizfor/vocabulary-flashcard-dataset/main/data/data.json',
    'anhviet109k.txt': 'https://raw.githubusercontent.com/manhminno/English-Vietnamese-Dictionary/master/data/english-vietnamese.txt',
    'en_50k.txt': 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt',
}

DISPLAY_CASE_MAP = {
    'i': 'I',
    'ok': 'OK',
    'tv': 'TV',
    'cd': 'CD',
    'dvd': 'DVD',
    't-shirt': 'T-shirt',
    'internet': 'Internet',
    'april': 'April',
    'august': 'August',
    'december': 'December',
    'february': 'February',
    'friday': 'Friday',
    'january': 'January',
    'july': 'July',
    'june': 'June',
    'march': 'March',
    'may': 'May',
    'monday': 'Monday',
    'november': 'November',
    'october': 'October',
    'saturday': 'Saturday',
    'september': 'September',
    'sunday': 'Sunday',
    'thursday': 'Thursday',
    'tuesday': 'Tuesday',
    'wednesday': 'Wednesday',
    'english': 'English',
}

US_TO_UK = {
    'behavior': 'behaviour',
    'color': 'colour',
    'favor': 'favour',
    'flavor': 'flavour',
    'honor': 'honour',
    'humor': 'humour',
    'labor': 'labour',
    'neighbor': 'neighbour',
    'rumor': 'rumour',
    'center': 'centre',
    'fiber': 'fibre',
    'meter': 'metre',
    'theater': 'theatre',
    'analyze': 'analyse',
    'apologize': 'apologise',
    'customize': 'customise',
    'emphasize': 'emphasise',
    'organize': 'organise',
    'realize': 'realise',
    'recognize': 'recognise',
    'fulfill': 'fulfil',
    'judgment': 'judgement',
    'program': 'programme',
    'gray': 'grey',
    'defense': 'defence',
    'license': 'licence',
    'offense': 'offence',
    'practice': 'practise',
    'tire': 'tyre',
    'traveler': 'traveller',
    'traveling': 'travelling',
}

POS_MAP = {
    'noun': 'noun',
    'verb': 'verb',
    'linking verb': 'verb',
    'auxiliary verb': 'verb',
    'modal verb': 'modal',
    'adjective': 'adj',
    'adverb': 'adv',
    'preposition': 'prep',
    'conjunction': 'conj',
    'pronoun': 'pron',
    'determiner': 'det',
    'indefinite article': 'article',
    'definite article': 'article',
    'number': 'num',
    'ordinal number': 'num',
    'exclamation': 'excl',
    'infinitive marker': 'prep',
}

NORM_TO_SKYPEDIA_POS = {
    'noun': {'N', 'noun', 'n'},
    'verb': {'V', 'verb'},
    'modal': {'V', 'verb'},
    'adj': {'A', 'adj'},
    'adv': {'D', 'adv'},
    'prep': {'E'},
    'conj': {'C'},
    'pron': {'P', 'pron'},
    'det': {'A', 'P'},
    'article': {'Z', 'A'},
    'num': {'M', 'N', 'A'},
    'excl': {'O'},
    'phrase': {'idiom', 'phrase', 'E', 'D'},
}

# Manual clean entries: word -> (pos, ipa, meaning, exampleEn, exampleVi, level)
# Any field set to None falls back to dictionary lookup.
MANUAL_OVERRIDES: dict[str, tuple[str | None, str | None, str | None, str | None, str | None, str | None]] = {
    'a': ('article', '/ə/', 'một (mạo từ không xác định)', 'I bought a new notebook this morning.', 'Sáng nay tôi đã mua một quyển sổ mới.', 'a1-a2'),
    'according to': ('prep', '/əˈkɔːrdɪŋ tuː/', 'theo như, dựa trên', 'According to the weather report, it will rain tonight.', 'Theo dự báo thời tiết, tối nay trời sẽ mưa.', 'a1-a2'),
    'afterwards': ('adv', '/ˈæftərwərdz/', 'sau đó, về sau', 'We had dinner and went for a walk afterwards.', 'Chúng tôi ăn tối rồi đi dạo sau đó.', 'b1'),
    'all right': ('adj', '/ˌɔːl ˈraɪt/', 'ổn, được rồi, bình an', 'Are you sure everything is all right?', 'Bạn có chắc mọi thứ đều ổn chứ?', 'a1-a2'),
    'amazed': ('adj', '/əˈmeɪzd/', 'kinh ngạc, ngạc nhiên', 'I was amazed by how quickly she learned Vietnamese.', 'Tôi rất ngạc nhiên khi cô ấy học tiếng Việt nhanh đến vậy.', 'b1'),
    'angrily': ('adv', '/ˈæŋɡrəli/', 'một cách giận dữ, tức giận', 'He slammed the door angrily and left the room.', 'Anh ấy tức giận đóng sầm cửa rồi rời khỏi phòng.', 'a1-a2'),
    'any more': ('adv', '/ˌeni ˈmɔːr/', 'nữa, không còn nữa', 'I do not live in that neighborhood any more.', 'Tôi không còn sống ở khu phố đó nữa.', 'a1-a2'),
    'anyway': ('adv', '/ˈeniweɪ/', 'dù sao đi nữa, dù thế nào', 'It was raining hard, but we went out anyway.', 'Trời mưa rất to nhưng dù sao chúng tôi vẫn ra ngoài.', 'a1-a2'),
    'arms': ('noun', '/ɑːrmz/', 'vũ khí, binh khí; hai cánh tay', 'The two countries agreed to reduce their nuclear arms.', 'Hai quốc gia đồng ý cắt giảm vũ khí hạt nhân.', 'b2'),
    'artistic': ('adj', '/ɑːrˈtɪstɪk/', 'có khiếu nghệ thuật, thuộc mỹ thuật', 'She has strong artistic talent in painting and design.', 'Cô ấy có năng khiếu nghệ thuật nổi bật về hội họa và thiết kế.', 'b2'),
    'based': ('adj', '/beɪst/', 'dựa trên, đặt trụ sở tại', 'Our team is based in Ho Chi Minh City.', 'Nhóm của chúng tôi làm việc tại Thành phố Hồ Chí Minh.', 'a1-a2'),
    'behavior': (None, '/bɪˈheɪvjər/', None, None, None, None),
    'blog': ('noun', '/blɒɡ/', 'nhật ký trực tuyến, trang blog', 'She writes a popular travel blog about Southeast Asia.', 'Cô ấy viết một trang blog du lịch nổi tiếng về Đông Nam Á.', 'a1-a2'),
    'bored': ('adj', '/bɔːrd/', 'chán nản, cảm thấy nhàm chán', 'The students grew bored during the long lecture.', 'Các học sinh cảm thấy chán trong bài giảng dài.', 'a1-a2'),
    'cannot': ('modal', '/ˈkænɒt/', 'không thể', 'I cannot open this file without the password.', 'Tôi không thể mở tệp này nếu không có mật khẩu.', 'a1-a2'),
    'cd': ('noun', '/ˌsiː ˈdiː/', 'đĩa CD (đĩa nhạc/dữ liệu)', 'He still keeps his favorite music on CD.', 'Anh ấy vẫn giữ những bản nhạc yêu thích trên đĩa CD.', 'a1-a2'),
    'customize': (None, '/ˈkʌstəmaɪz/', None, None, None, None),
    'dressed': ('adj', '/drest/', 'đã mặc quần áo, ăn mặc', 'Get dressed quickly or we will miss the bus.', 'Hãy mặc đồ nhanh lên nếu không chúng ta sẽ lỡ xe buýt.', 'a1-a2'),
    'driving': ('noun', '/ˈdraɪvɪŋ/', 'việc lái xe', 'Safe driving requires full attention on the road.', 'Lái xe an toàn đòi hỏi sự tập trung hoàn toàn trên đường.', 'a1-a2'),
    'dvd': ('noun', '/ˌdiː viː ˈdiː/', 'đĩa DVD (đĩa video/dữ liệu)', 'We watched the classic movie on DVD last night.', 'Tối qua chúng tôi đã xem bộ phim kinh điển đó trên đĩa DVD.', 'a1-a2'),
    'easily': ('adv', '/ˈiːzəli/', 'dễ dàng, không khó khăn', 'You can easily reach the station on foot in five minutes.', 'Bạn có thể dễ dàng đi bộ tới nhà ga trong năm phút.', 'a1-a2'),
    'ethical': ('adj', '/ˈeθɪkl/', 'thuộc đạo đức, có đạo đức', 'Companies must follow ethical standards in business.', 'Các công ty phải tuân thủ chuẩn mực đạo đức trong kinh doanh.', 'b2'),
    'everybody': ('pron', '/ˈevribɒdi/', 'mọi người, tất cả mọi người', 'Everybody enjoyed the concert last weekend.', 'Mọi người đều rất thích buổi hòa nhạc cuối tuần trước.', 'a1-a2'),
    'everyone': ('pron', '/ˈevriwʌn/', 'mọi người, ai cũng', 'Please make sure everyone gets a copy of the handout.', 'Vui lòng đảm bảo mọi người đều nhận được bản tài liệu phát tay.', 'a1-a2'),
    'fiber': (None, '/ˈfaɪbər/', None, None, None, None),
    'fulfill': (None, '/fʊlˈfɪl/', None, None, None, None),
    'goodbye': ('excl', '/ˌɡʊdˈbaɪ/', 'tạm biệt, chào tạm biệt', 'She waved goodbye as the train pulled away.', 'Cô ấy vẫy tay chào tạm biệt khi đoàn tàu rời bến.', 'a1-a2'),
    'grey': ('adj', '/ɡreɪ/', 'màu xám, u ám', 'Thick grey clouds covered the sky before the storm.', 'Những đám mây xám dày đặc phủ kín bầu trời trước cơn bão.', 'a1-a2'),
    'gulf': (None, '/ɡʌlf/', None, None, None, None),
    'have to': ('modal', '/ˈhæv tuː/', 'phải, cần phải', 'I have to finish this report before Friday afternoon.', 'Tôi phải hoàn thành báo cáo này trước chiều thứ Sáu.', 'a1-a2'),
    'hello': ('excl', '/həˈloʊ/', 'xin chào, chào bạn', 'Hello, is anyone available to help me right now?', 'Xin chào, hiện tại có ai rảnh giúp tôi một chút không?', 'a1-a2'),
    'humor': (None, '/ˈhjuːmər/', None, None, None, None),
    'humorous': ('adj', '/ˈhjuːmərəs/', 'hài hước, dí dỏm', 'The speaker told a humorous story to relax the audience.', 'Diễn giả kể một câu chuyện hài hước để khán giả thoải mái hơn.', 'b2'),
    'i': ('pron', '/aɪ/', 'tôi, mình, tớ', 'I study English for twenty minutes every morning.', 'Tôi học tiếng Anh hai mươi phút mỗi buổi sáng.', 'a1-a2'),
    'ice cream': ('noun', '/ˈaɪs kriːm/', 'kem lạnh', 'The children ordered chocolate ice cream after lunch.', 'Lũ trẻ gọi kem sô-cô-la sau bữa trưa.', 'a1-a2'),
    'impressed': ('adj', '/ɪmˈprest/', 'ấn tượng, thán phục', 'The judges were impressed by her clear presentation.', 'Ban giám khảo rất ấn tượng với bài thuyết trình rõ ràng của cô ấy.', 'b1'),
    'judgment': (None, '/ˈdʒʌdʒmənt/', None, None, None, None),
    'labor': (None, '/ˈleɪbər/', None, None, None, None),
    'located': ('adj', '/loʊˈkeɪtɪd/', 'tọa lạc tại, nằm ở', 'The museum is located right across from the central park.', 'Bảo tàng tọa lạc ngay đối diện công viên trung tâm.', 'b1'),
    'matching': ('adj', '/ˈmætʃɪŋ/', 'phù hợp, đồng bộ, ăn ý', 'She wore a blue jacket with a matching scarf.', 'Cô ấy mặc áo khoác xanh cùng chiếc khăn quàng đồng màu.', 'b2'),
    'mislead': (None, '/ˌmɪsˈliːd/', None, None, None, None),
    'next to': ('prep', '/ˈnekst tuː/', 'bên cạnh, kế bên', 'Please sit next to me during the meeting.', 'Vui lòng ngồi bên cạnh tôi trong cuộc họp.', 'a1-a2'),
    'no one': ('pron', '/ˈnoʊ wʌn/', 'không ai cả, chẳng ai', 'No one answered the phone when I called twice.', 'Không ai nghe máy khi tôi gọi hai lần.', 'a1-a2'),
    "o'clock": ('adv', '/əˈklɒk/', 'giờ đúng (khi nói giờ)', 'Our flight leaves at eight o\'clock sharp.', 'Chuyến bay của chúng tôi khởi hành đúng tám giờ.', 'a1-a2'),
    'ok': ('excl', '/ˌoʊ ˈkeɪ/', 'được, ổn, đồng ý', 'OK, let us meet outside the library at noon.', 'Được rồi, chúng ta gặp nhau ngoài thư viện lúc trưa nhé.', 'a1-a2'),
    'per cent': ('noun', '/pər ˈsent/', 'phần trăm (%)', 'More than eighty per cent of students passed the exam.', 'Hơn tám mươi phần trăm học sinh đã vượt qua kỳ thi.', 'a1-a2'),
    'perhaps': ('adv', '/pərˈhæps/', 'có lẽ, có thể, biết đâu', 'Perhaps we should leave earlier to avoid heavy traffic.', 'Có lẽ chúng ta nên đi sớm hơn để tránh kẹt xe.', 'a1-a2'),
    'prepared': ('adj', '/prɪˈpeərd/', 'sẵn sàng, đã chuẩn bị kỹ', 'Be fully prepared before entering the interview room.', 'Hãy chuẩn bị thật kỹ trước khi bước vào phòng phỏng vấn.', 'b1'),
    'shall': ('modal', '/ʃæl/', 'sẽ, nên (gợi ý lịch sự)', 'Shall we take a short break before continuing?', 'Chúng ta nghỉ giải lao một chút trước khi tiếp tục nhé?', 'a1-a2'),
    'shocked': ('adj', '/ʃɒkt/', 'bị sốc, bàng hoàng, sửng sốt', 'Everyone was shocked by the sudden announcement.', 'Mọi người đều bàng hoàng trước thông báo đột ngột đó.', 'b1'),
    'southern': ('adj', '/ˈsʌðərn/', 'thuộc phía nam, phương nam', 'Southern Vietnam enjoys warm weather all year round.', 'Miền Nam Việt Nam có thời tiết ấm áp quanh năm.', 'b1'),
    'strongly': ('adv', '/ˈstrɒŋli/', 'một cách mạnh mẽ, hết sức', 'Doctors strongly advise getting enough sleep every night.', 'Các bác sĩ khuyên mạnh mẽ nên ngủ đủ giấc mỗi đêm.', 'b1'),
    't-shirt': ('noun', '/ˈtiː ʃɜːrt/', 'áo phông, áo thun ngắn tay', 'He put on a clean white T-shirt and jeans.', 'Anh ấy mặc một chiếc áo thun trắng sạch và quần jeans.', 'a1-a2'),
    'through': ('prep', '/θruː/', 'xuyên qua, thông qua, suốt', 'The path leads straight through the pine forest.', 'Con đường dẫn thẳng xuyên qua rừng thông.', 'a1-a2'),
    'tomorrow': ('adv', '/təˈmɒroʊ/', 'ngày mai', 'We will announce the final results tomorrow morning.', 'Chúng tôi sẽ công bố kết quả cuối cùng vào sáng mai.', 'a1-a2'),
    'tonight': ('adv', '/təˈnaɪt/', 'tối nay, đêm nay', 'Do you have any plans for tonight?', 'Tối nay bạn có kế hoạch gì chưa?', 'a1-a2'),
    'traditional': ('adj', '/trəˈdɪʃənl/', 'truyền thống, cổ truyền', 'Families prepare traditional dishes during the Lunar New Year.', 'Các gia đình chuẩn bị những món ăn truyền thống trong dịp Tết.', 'a1-a2'),
    'tv': ('noun', '/ˌtiː ˈviː/', 'ti vi, vô tuyến truyền hình', 'We rarely watch TV on weekday evenings.', 'Chúng tôi hiếm khi xem ti vi vào các buổi tối trong tuần.', 'a1-a2'),
    'used to': ('modal', '/ˈjuːst tuː/', 'đã từng (thói quen trong quá khứ)', 'I used to walk to school every day when I was young.', 'Hồi nhỏ tôi từng đi bộ đến trường mỗi ngày.', 'a1-a2'),
    'water': ('noun', '/ˈwɔːtər/', 'nước, nước uống; tưới nước', 'Drink plenty of clean water throughout the day.', 'Hãy uống thật nhiều nước sạch suốt cả ngày.', 'a1-a2'),
    'abandon': ('verb', '/əˈbændən/', 'từ bỏ, bỏ rơi', 'Never abandon your goals when things get difficult.', 'Đừng bao giờ từ bỏ mục tiêu khi mọi thứ trở nên khó khăn.', 'b2'),
    'negotiate': ('verb', '/nɪˈɡoʊʃieɪt/', 'đàm phán, thương lượng', 'The two companies are trying to negotiate a fair contract.', 'Hai công ty đang cố gắng đàm phán một bản hợp đồng công bằng.', 'b2'),
    # Core modals, determiners, pronouns, comparatives & high-frequency words with noisy dict senses
    'almost': ('adv', '/ˈɔːlmoʊst/', 'hầu như, gần như', 'We are almost ready to start the presentation.', '', 'a1-a2'),
    'baseball': ('noun', '/ˈbeɪsbɔːl/', 'bóng chày', 'They play baseball together every Saturday afternoon.', '', 'a1-a2'),
    'better': ('adj', '/ˈbetər/', 'tốt hơn (so sánh hơn của good)', 'Your pronunciation is much better than last month.', '', 'a1-a2'),
    'call': ('verb', '/kɔːl/', 'gọi điện, kêu gọi; cuộc gọi', 'Please call me when you arrive at the station.', '', 'a1-a2'),
    'can': ('modal', '/kæn/', 'có thể, biết cách', 'She can speak both English and Japanese fluently.', '', 'a1-a2'),
    'capital': ('noun', '/ˈkæpɪtl/', 'thủ đô; vốn đầu tư; chữ hoa', 'Hanoi is the capital city of Vietnam.', '', 'a1-a2'),
    'could': ('modal', '/kʊd/', 'có thể (quá khứ của can / lời nhờ lịch sự)', 'Could you speak a little more slowly, please?', '', 'a1-a2'),
    'deliberately': ('adv', '/dɪˈlɪbərətli/', 'cố ý, chủ tâm', 'He deliberately ignored my message all day.', '', 'b2'),
    'equally': ('adv', '/ˈiːkwəli/', 'ngang nhau, bình đẳng, như nhau', 'Both solutions are equally effective for this problem.', '', 'b1'),
    'exciting': ('adj', '/ɪkˈsaɪtɪŋ/', 'thú vị, hào hứng, sôi động', 'We heard some very exciting news this morning.', '', 'a1-a2'),
    'finish': ('verb', '/ˈfɪnɪʃ/', 'hoàn thành, kết thúc', 'I need another hour to finish my homework.', '', 'a1-a2'),
    'front': ('noun', '/frʌnt/', 'phía trước, mặt trước', 'Meet me at the front entrance of the building.', '', 'a1-a2'),
    'heavy': ('adj', '/ˈhevi/', 'nặng, nặng nề; dữ dội', 'This suitcase is too heavy for me to lift alone.', '', 'a1-a2'),
    'her': ('det', '/hɜːr/', 'của cô ấy, của bà ấy', 'She forgot her umbrella at the coffee shop.', '', 'a1-a2'),
    'hers': ('pron', '/hɜːrz/', 'cái của cô ấy', 'This black notebook on the desk is hers.', '', 'a1-a2'),
    'his': ('det', '/hɪz/', 'của anh ấy, của ông ấy', 'He parked his bicycle outside the library.', '', 'a1-a2'),
    'including': ('prep', '/ɪnˈkluːdɪŋ/', 'bao gồm, kể cả', 'Ten people attended, including two new interns.', '', 'a1-a2'),
    'its': ('det', '/ɪts/', 'của nó', 'The dog wagged its tail happily at the door.', '', 'a1-a2'),
    'lost': ('adj', '/lɒst/', 'bị lạc, bị mất, thua cuộc', 'We got lost because our phone battery died.', '', 'a1-a2'),
    'may': ('modal', '/meɪ/', 'có thể, có lẽ (xin phép/khả năng)', 'You may leave early once your work is done.', '', 'a1-a2'),
    'might': ('modal', '/maɪt/', 'có lẽ, có thể (khả năng thấp)', 'Take a jacket because it might get cold tonight.', '', 'a1-a2'),
    'must': ('modal', '/mʌst/', 'phải, bắt buộc phải', 'You must wear a helmet when riding a motorbike.', '', 'a1-a2'),
    'my': ('det', '/maɪ/', 'của tôi', 'My favorite subject at school is English.', '', 'a1-a2'),
    'normal': ('adj', '/ˈnɔːrml/', 'bình thường, thông thường', 'Her temperature is completely normal today.', '', 'a1-a2'),
    'our': ('det', '/ˈaʊər/', 'của chúng tôi, của chúng ta', 'Our class is organizing a trip next weekend.', '', 'a1-a2'),
    'please': ('excl', '/pliːz/', 'làm ơn, xin vui lòng', 'Could you pass me the salt, please?', '', 'a1-a2'),
    'popular': ('adj', '/ˈpɒpjələr/', 'phổ biến, được yêu thích', 'Pho is one of the most popular dishes in Vietnam.', '', 'a1-a2'),
    'quite': ('adv', '/kwaɪt/', 'khá là, tương đối; hoàn toàn', 'I quite enjoy listening to podcasts while walking.', '', 'a1-a2'),
    'scary': ('adj', '/ˈskeri/', 'đáng sợ, rùng rợn', 'That horror movie was way too scary for me.', '', 'a1-a2'),
    'should': ('modal', '/ʃʊd/', 'nên, cần nên', 'You should review your flashcards every evening.', '', 'a1-a2'),
    'similarly': ('adv', '/ˈsɪmələrli/', 'tương tự như vậy', 'Similarly, regular sleep improves long-term memory.', '', 'b2'),
    'suddenly': ('adv', '/ˈsʌdənli/', 'đột nhiên, bỗng dưng', 'The lights suddenly went out during the storm.', '', 'a1-a2'),
    'teenage': ('adj', '/ˈtiːneɪdʒ/', 'thuộc lứa tuổi thiếu niên (13–19)', 'He started learning guitar during his teenage years.', '', 'a1-a2'),
    'thanks': ('excl', '/θæŋks/', 'cảm ơn', 'Thanks for helping me carry those heavy boxes.', '', 'a1-a2'),
    'their': ('det', '/ðer/', 'của họ, của chúng', 'The students handed in their essays on time.', '', 'a1-a2'),
    'will': ('modal', '/wɪl/', 'sẽ (thì tương lai)', 'I will send you the notes right after class.', '', 'a1-a2'),
    'win': ('verb', '/wɪn/', 'thắng, giành chiến thắng', 'Our team trained hard to win the tournament.', '', 'a1-a2'),
    'would': ('modal', '/wʊd/', 'sẽ, muốn (lời mời/giả định lịch sự)', 'Would you like a cup of green tea?', '', 'a1-a2'),
    'your': ('det', '/jʊr/', 'của bạn, của các bạn', 'Please write your full name at the top of the page.', '', 'a1-a2'),
    'hell': ('noun', '/hel/', 'địa ngục, tình cảnh khốn khổ', 'The traffic jam this morning was absolute hell.', '', 'b2'),
    'pretend': ('verb', '/prɪˈtend/', 'giả vờ, làm bộ', 'He pretended not to hear my question.', '', 'b1'),
    'package': ('noun', '/ˈpækɪdʒ/', 'bưu kiện, gói hàng', 'A delivery package arrived for you this morning.', '', 'b1'),
    'daily': ('adj', '/ˈdeɪli/', 'hằng ngày, mỗi ngày', 'Many people still read a daily newspaper.', '', 'a1-a2'),
    'blonde': ('adj', '/blɒnd/', 'tóc vàng hoe', 'She has long blonde hair and blue eyes.', '', 'a1-a2'),
    'backwards': ('adv', '/ˈbækwərdz/', 'ngược lại, lùi về phía sau', 'I lost my balance and fell backwards.', '', 'b1'),
    'fly': ('verb', '/flaɪ/', 'bay, đi máy bay; con ruồi', 'Birds fly south before winter arrives.', '', 'a1-a2'),
    'cast': ('noun', '/kæst/', 'dàn diễn viên; ném, đúc', 'Bonus features include interviews with the cast and crew.', '', 'b2'),
    'ski': ('verb', '/skiː/', 'trượt tuyết; ván trượt tuyết', 'We learned to ski in the mountains last winter.', '', 'a1-a2'),
    'royal': ('adj', '/ˈrɔɪəl/', 'thuộc hoàng gia, hoàng tộc', 'Thousands gathered outside the royal palace.', '', 'b1'),
}

# Clean up known bad domain tags / archaic / vulgar / cross-ref definitions
BAD_DEF_SUBSTRS = (
    '(xem)', 'xem ', 'như ', '(từ cổ', '(cổ)', '(hiếm)', '(từ lóng', '(thô tục',
    'đi đái', 'đại tiện', 'bộ phận sinh dục', 'dương vật', 'âm đạo', 'giao cấu',
    'thưng nghiệp', 'strêt', 'bộm (nhiếp ảnh)', '(chính trị)', 'đùa bỡn', 'giễu cợt',
    '(thông tục)', '(như)', '==', 'tương tự', 'viết tắt của',
)

DOMAIN_TAG_RE = re.compile(
    r'^\((?:hàng hải|động vật học|thực vật học|toán học|y học|hóa học|vật lý|'
    r'sinh học|địa chất|kiến trúc|âm nhạc|thể thao|pháp lý|quân sự|tôn giáo|'
    r'kinh tế|tài chính|kỹ thuật|điện tử|ngôn ngữ học|triết học|văn học|sử học|'
    r'thương mại|thiên văn|tâm lý|cơ khí|nghành|ngành|mỹ|anh|úc|phương ngữ|từ mỹ|'
    r'từ anh|địa lý|nghệ thuật|sân khấu|nhiếp ảnh|giải phẫu|dược học|nông nghiệp|'
    r'hội họa|in ấn|đánh máy|bóng đá|quần vợt|đường sắt|hàng không)[^)]*\)\s*',
    re.IGNORECASE,
)

# Synthetic / noisy Skypedia example patterns to skip
BAD_SKYPEDIA_EX_RES = [
    re.compile(r'points to\b', re.IGNORECASE),
    re.compile(r'^the entry\b', re.IGNORECASE),
    re.compile(r'^the team had to\b', re.IGNORECASE),
    re.compile(r'^she tried to\b.+\bthe issue\.?$', re.IGNORECASE),
    re.compile(r'^he tried to\b.+\bthe issue\.?$', re.IGNORECASE),
    re.compile(r'^they\s+\w+\s+the old plan at dawn\.?$', re.IGNORECASE),
    re.compile(r'^we need to\s+\w+\s+this problem soon\.?$', re.IGNORECASE),
    re.compile(r'^this is a\s+\w+\s+situation\.?$', re.IGNORECASE),
    re.compile(r'^the\s+\w+\s+was very clear\.?$', re.IGNORECASE),
]

ASCII_EX_RE = re.compile(r"^[A-Za-z0-9 ,.'?!:;()-]+$")
CLEAN_SENTENCE_RE = re.compile(r"^[A-Z][A-Za-z0-9 ,.'?!:;()-]{14,120}[.?!]$")

LEGACY_TEMPLATES_EN = (
    'often appears in everyday english',
    'in daily practice',
    'example in real life',
    'during the discussion',
    'helps you read more naturally',
    'practice using',
    'commonly used word in english',
)

LEGACY_TEMPLATES_VI = (
    'ví dụ minh họa cho từ',
    'thường xuất hiện trong tiếng anh',
    'luyện đặt câu tiếng anh',
    'từ tiếng anh thông dụng:',
)

OCR_BAD_SUBSTRS = ('strêt', 'thưng nghiệp', '(xem)', 'nhân tạo gi', 'cửa sổ gi', 'bộm (nhiếp ảnh)')


def download_sources() -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    for filename, url in SOURCES.items():
        dest = CACHE_DIR / filename
        if dest.exists() and dest.stat().st_size > 1000:
            print(f'[cache] {filename} ({dest.stat().st_size // 1024} KB)')
            continue
        print(f'[fetch] {filename} ...')
        urllib.request.urlretrieve(url, dest)
        print(f'[done]  {filename} ({dest.stat().st_size // 1024} KB)')


def load_original_curated() -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Read original curated entries from `main:src/data/oxford3000.ts` (pre-JSON) or `main:src/data/oxford3000.json`."""
    try:
        src = subprocess.check_output(
            ['git', 'show', 'main:src/data/oxford3000.ts'],
            cwd=REPO_ROOT,
            text=True,
            encoding='utf-8',
        )
    except subprocess.CalledProcessError:
        src = ''

    if 'export const OXFORD_3000_EXTENDED_ENTRIES' not in src:
        # Post-JSON main: load all 3,446 baseline entries directly from main:src/data/oxford3000.json
        try:
            raw_json = subprocess.check_output(
                ['git', 'show', 'main:src/data/oxford3000.json'],
                cwd=REPO_ROOT,
                text=True,
                encoding='utf-8',
            )
        except subprocess.CalledProcessError:
            raw_json = OUTPUT_PATH.read_text(encoding='utf-8')
        rows = json.loads(raw_json)
        base_entries = [
            {
                'word': r[0],
                'pos': r[1],
                'ipa': r[2],
                'meaning': r[3],
                'exampleEn': r[4],
                'exampleVi': r[5],
                'level': r[6],
            }
            for r in rows
        ]
        return base_entries, []

    base_block = src.split('export const OXFORD_3000_EXTENDED_ENTRIES')[0]
    ext_block = src.split('export const OXFORD_3000_EXTENDED_ENTRIES')[1].split(
        'export const OXFORD_3000_FULL_CURATED'
    )[0]

    base_entries: list[dict[str, str]] = []
    obj_re = re.compile(
        r"\{\s*word:\s*'([^']+)',\s*pos:\s*'([^']+)',\s*ipa:\s*'([^']*)',\s*"
        r"meaning:\s*'([^']+)',\s*exampleEn:\s*'([^']+)',\s*exampleVi:\s*'([^']+)',\s*"
        r"tag:\s*'([^']+)'\s*\}"
    )
    for m in obj_re.finditer(base_block):
        word, pos, ipa, meaning, ex_en, ex_vi, tag = m.groups()
        lvl = 'a1-a2' if 'A1-A2' in tag else ('b1' if 'B1' in tag else 'b2')
        base_entries.append({
            'word': word,
            'pos': pos,
            'ipa': ipa,
            'meaning': meaning,
            'exampleEn': ex_en,
            'exampleVi': ex_vi,
            'level': lvl,
        })

    ext_entries: list[dict[str, str]] = []
    seen = {e['word'].lower().strip() for e in base_entries}
    for m in re.finditer(r"\['([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)'\]", ext_block):
        word, pos, meaning, lvl = m.groups()
        key = word.lower().strip()
        if key in seen:
            continue
        seen.add(key)
        ext_entries.append({
            'word': word,
            'pos': pos,
            'ipa': '',
            'meaning': meaning,
            'exampleEn': '',
            'exampleVi': '',
            'level': lvl,
        })

    return base_entries, ext_entries


def load_tyypgzl() -> dict[str, list[dict[str, Any]]]:
    data = json.loads((CACHE_DIR / 'tyypgzl_full_word.json').read_text(encoding='utf-8'))
    by_word: dict[str, list[dict[str, Any]]] = {}
    for item in data:
        v = item.get('value', {})
        w = str(v.get('word', '')).strip().lower()
        if w:
            by_word.setdefault(w, []).append(v)
    return by_word


def load_dnizfor() -> dict[str, tuple[str, str, str]]:
    data = json.loads((CACHE_DIR / 'dnizfor_data.json').read_text(encoding='utf-8'))
    by_word: dict[str, tuple[str, str, str]] = {}
    for item in data:
        w = str(item.get('word', '')).strip().lower()
        vi = next((str(t.get('translation', '')).strip() for t in item.get('translations', []) if t.get('language') == 'vi'), '')
        if w and vi and w not in by_word:
            by_word[w] = (str(item.get('type', '')).strip().lower(), str(item.get('level', '')).strip().upper(), vi)
    return by_word


def parse_anhviet109k(target_words: set[str]) -> dict[str, dict[str, Any]]:
    raw = (CACHE_DIR / 'anhviet109k.txt').read_text(encoding='utf-8-sig', errors='replace')
    av_map: dict[str, dict[str, Any]] = {}
    cur_w: str | None = None
    cur_ipa = ''
    cur_pos = ''
    cur_defs: list[tuple[str, str]] = []
    cur_exs: list[tuple[str, str, str]] = []

    def flush() -> None:
        nonlocal cur_w, cur_ipa, cur_pos, cur_defs, cur_exs
        if cur_w and cur_w in target_words and cur_w not in av_map:
            av_map[cur_w] = {'ipa': cur_ipa, 'defs': cur_defs[:], 'exs': cur_exs[:]}
        cur_w = None
        cur_ipa = ''
        cur_pos = ''
        cur_defs = []
        cur_exs = []

    for line in raw.splitlines():
        if line.startswith('@'):
            flush()
            rest = line[1:].strip()
            m = re.match(r'^([^/]+?)(?:\s+(/[^/]+/))?$', rest)
            if m:
                w = m.group(1).strip().lower()
                if w in target_words:
                    cur_w = w
                    cur_ipa = m.group(2) or ''
        elif cur_w:
            if line.startswith('*'):
                cur_pos = line[1:].strip().lower()
            elif line.startswith('-'):
                d = line[1:].strip()
                if d:
                    cur_defs.append((cur_pos, d))
            elif line.startswith('=') and '+' in line:
                en, vi = line[1:].split('+', 1)
                en = en.strip()
                vi = vi.strip()
                if en and vi:
                    cur_exs.append((cur_pos, en, vi))
    flush()
    return av_map


def normalize_ipa(raw_ipa: str) -> str:
    s = str(raw_ipa or '').strip()
    if not s:
        return ''
    # Take first variant if comma/semicolon separated
    s = re.split(r'[,;]', s)[0].strip()
    s = s.strip('/').strip()
    if not s:
        return ''
    # Clean odd characters if any, keep standard IPA
    return f'/{s}/'


def normalize_level(raw_level: str) -> str:
    lv = str(raw_level or '').strip().upper()
    if lv in ('A1', 'A2'):
        return 'a1-a2'
    if lv == 'B1':
        return 'b1'
    return 'b2'


def level_sort_rank(raw_level: str) -> int:
    lv = str(raw_level or '').strip().upper()
    return {'A1': 0, 'A2': 1, 'B1': 2, 'B2': 3, 'C1': 4}.get(lv, 5)


def pick_tyypgzl_entry(word: str, tyy_map: dict[str, list[dict[str, Any]]]) -> dict[str, Any] | None:
    entries = tyy_map.get(word)
    if not entries:
        uk = US_TO_UK.get(word)
        if uk:
            entries = tyy_map.get(uk)
    if not entries:
        return None
    # Prefer lowest CEFR level (core Oxford 3000 sense)
    return sorted(entries, key=lambda e: level_sort_rank(str(e.get('level', ''))))[0]


def pick_ipa(word: str, tyy_map: dict[str, list[dict[str, Any]]], skypedia_cur: sqlite3.Cursor) -> str:
    candidates: list[str] = []
    for key in [word, US_TO_UK.get(word, '')]:
        if not key:
            continue
        for entry in tyy_map.get(key, []):
            phon = entry.get('phonetics', {}) or {}
            if phon.get('us'):
                candidates.append(str(phon['us']))
            if phon.get('uk'):
                candidates.append(str(phon['uk']))
    for c in candidates:
        norm = normalize_ipa(c)
        if norm:
            return norm

    # Fallback to Skypedia pronunciations
    rows = skypedia_cur.execute(
        '''
        SELECT p.region, p.ipa
        FROM words w
        JOIN pronunciations p ON w.id = p.word_id
        WHERE w.word = ?
        ''',
        (word,),
    ).fetchall()
    if rows:
        def reg_rank(r: tuple[Any, Any]) -> int:
            reg = str(r[0] or '').lower()
            if 'us' in reg or 'name' in reg or 'american' in reg:
                return 0
            if not reg:
                return 1
            if 'uk' in reg or 'bre' in reg:
                return 2
            return 3
        rows.sort(key=reg_rank)
        for _, ipa in rows:
            norm = normalize_ipa(str(ipa))
            if norm:
                return norm

    return ''


def clean_vi_definition(raw_def: str) -> str:
    d = str(raw_def or '').strip()
    d = re.sub(r'^[,;:.•\-–—\s]+', '', d)
    # Remove double-paren domain tags like ((toán học)) or ((nghĩa đen) & (nghĩa bóng))
    d = re.sub(r'\(\([^)]*\)(?:\s*&\s*\([^)]*\))?\)', '', d)
    d = re.sub(r'\s+', ' ', d)
    if not d:
        return ''
    low = d.lower()
    if any(bad in low for bad in BAD_DEF_SUBSTRS):
        return ''
    if low.startswith('('):
        stripped = DOMAIN_TAG_RE.sub('', d).strip()
        if not stripped or stripped == d:
            # Skip obscure tagged-only sense
            return ''
        d = stripped
    d = re.sub(r'^[,;:.•\-–—\s]+', '', d)
    d = re.sub(r'\s+([,.;:])', r'\1', d)
    d = d.rstrip('.;, ')
    if not d or len(d) < 2:
        return ''
    # Remove trailing incomplete parens
    if d.count('(') != d.count(')'):
        d = re.sub(r'\s*\([^)]*$', '', d).strip()
    # Strip internal parenthetical cross-refs like "(như) ..."
    d = re.sub(r'\s*\([^)]{25,}\)', '', d).strip()
    if not d or len(d) > 85:
        return ''
    # Reject leftover English-only multi-word glosses like "very; much"
    if d.isascii() and (';' in d or len(d.split()) >= 2):
        return ''
    # Lowercase first letter unless acronym or proper noun lookalike
    if len(d) > 1 and d[0].isupper() and d[1].islower():
        d = d[0].lower() + d[1:]
    return d


def pick_meaning(
    word: str,
    norm_pos: str,
    skypedia_cur: sqlite3.Cursor,
    dniz_map: dict[str, tuple[str, str, str]],
    av_map: dict[str, dict[str, Any]],
) -> str:
    # Check Skypedia rows first, preferring matching POS
    rows = skypedia_cur.execute(
        '''
        SELECT d.pos, d.definition
        FROM words w
        JOIN word_definitions wd ON w.id = wd.word_id
        JOIN definitions d ON wd.definition_id = d.id
        WHERE w.word = ?
        ''',
        (word,),
    ).fetchall()

    preferred_pos = NORM_TO_SKYPEDIA_POS.get(norm_pos, set())

    def collect_cleaned(raw_defs: list[str]) -> str:
        chosen: list[str] = []
        seen_norm: set[str] = set()
        for raw_d in raw_defs:
            cleaned = clean_vi_definition(raw_d)
            if not cleaned:
                continue
            key = cleaned.lower()
            if key in seen_norm:
                continue
            # Avoid appending a huge 2nd/3rd sense
            if chosen and (len(', '.join(chosen)) + len(cleaned) + 2 > 75):
                break
            seen_norm.add(key)
            chosen.append(cleaned)
            if len(chosen) >= 2:
                break
        return ', '.join(chosen)

    # 1. Exact POS match in Skypedia (clean non-domain first)
    matching_defs = [d for p, d in rows if p in preferred_pos]
    all_defs = [d for _, d in rows]

    # Prefer general senses (those not starting with '(') over domain-tagged ones
    matching_general = [d for d in matching_defs if not str(d).strip().lstrip(', ').startswith('(')]
    candidate = collect_cleaned(matching_general) or collect_cleaned(matching_defs)

    # 2. If dnizfor has a concise clean meaning matching POS (great for nouns/verbs), prefer it when Skypedia is missing/verbose
    dniz = dniz_map.get(word)
    if dniz:
        d_pos, _, d_vi = dniz
        d_clean = clean_vi_definition(d_vi)
        if d_clean and d_pos == norm_pos and (not candidate or len(d_clean) <= 40):
            return d_clean

    if candidate:
        return candidate

    # 3. Any POS in Skypedia
    all_general = [d for d in all_defs if not str(d).strip().lstrip(', ').startswith('(')]
    candidate = collect_cleaned(all_general) or collect_cleaned(all_defs)
    if candidate:
        return candidate

    # 4. Fallback to anhviet109k
    av = av_map.get(word)
    if av and av['defs']:
        av_defs = [d for _, d in av['defs']]
        candidate = collect_cleaned(av_defs)
        if candidate:
            return candidate

    # 5. Any dnizfor entry even if POS differed
    if dniz:
        d_clean = clean_vi_definition(dniz[2])
        if d_clean:
            return d_clean

    return ''


def clean_bilingual_example(word: str, en_raw: str, vi_raw: str) -> tuple[str, str] | None:
    en = re.sub(r'\s+', ' ', str(en_raw or '')).strip()
    vi = re.sub(r'\s+', ' ', str(vi_raw or '')).strip()

    if not en or not vi:
        return None
    if '_' in en or not ASCII_EX_RE.match(en):
        return None
    if len(en) < 18 or len(en) > 105:
        return None
    words = en.split()
    if len(words) < 4:
        return None
    # Reject dictionary abbreviation style entries like "to ... sth" or "sb"
    low_en = en.lower()
    if any(tok in low_en for tok in (' sth', ' sb', 'etc.', 'e.g.', 'i.e.', '...', 'a.m.', 'p.m.')):
        return None
    # Require the target word (or close prefix) to appear
    w_low = word.lower().strip()
    if len(w_low) >= 3 and w_low[:3] not in low_en:
        return None
    # Reject Vietnamese translation artifacts/tags/truncations
    low_vi = vi.lower()
    if len(vi) < 10 or len(vi) > 125:
        return None
    if any(bad in low_vi for bad in ('(hàng hải)', '(từ cổ', '(thông tục)', '(từ lóng', '(nghĩa bóng)', '(thưng nghiệp)', '(xem)', '(', ')')):
        return None
    if re.search(r'\s(gi|c|m|n|v|t|d)$', low_vi):
        return None
    if any(bad in low_en for bad in ('strêt',)):
        return None
    # Capitalize English sentence and ensure ending punctuation
    en = en[0].upper() + en[1:]
    if en[-1] not in '.?!':
        # Only accept clauses that look like full sentences (subject/verb heuristic)
        if not re.match(r'^(I|You|He|She|It|We|They|There|This|That|These|Those|Do|Does|Did|Can|Could|Will|Would|Should|May|Please|Always|Never|Let|Don\'t|What|When|Where|Why|How|Who)\b', en):
            return None
        en += '.'
    vi = vi[0].upper() + vi[1:]
    if vi[-1] not in '.?!':
        vi += '.'
    return en, vi


def clean_english_only_example(ex_raw: str) -> str:
    ex = re.sub(r'\s+', ' ', str(ex_raw or '')).strip()
    if not ex or '_' in ex:
        return ''
    if any(bad in ex.lower() for bad in ('somebody', 'something', 'sb/sth', '…', '...', '/', '<', '>', '[', ']', '(', ')')):
        return ''
    if not ASCII_EX_RE.match(ex):
        return ''
    for pat in BAD_SKYPEDIA_EX_RES:
        if pat.search(ex):
            return ''
    if len(ex) < 16 or len(ex) > 115:
        return ''
    if len(ex.split()) < 4:
        return ''
    # Drop lines that still look like Oxford bold-prefix grammar patterns starting with lowercase
    if not ex[0].isupper():
        return ''
    if ex[-1] not in '.?!':
        return ''
    if not CLEAN_SENTENCE_RE.match(ex):
        return ''
    return ex


def pick_examples(
    word: str,
    tyy_map: dict[str, list[dict[str, Any]]],
    skypedia_cur: sqlite3.Cursor,
    av_map: dict[str, dict[str, Any]],
) -> tuple[str, str]:
    # 1. Real Oxford Learner's Dictionary example from tyypgzl (cleanest modern English sentences!)
    for key in [word, US_TO_UK.get(word, '')]:
        if not key:
            continue
        for entry in tyy_map.get(key, []):
            for ex_raw in entry.get('examples', []) or []:
                ex = clean_english_only_example(str(ex_raw))
                if ex:
                    return ex, ''

    # 2. Clean English example from Skypedia (skipping synthetic templates)
    rows = skypedia_cur.execute(
        '''
        SELECT wd.example
        FROM words w
        JOIN word_definitions wd ON w.id = wd.word_id
        WHERE w.word = ? AND wd.example IS NOT NULL
        LIMIT 25
        ''',
        (word,),
    ).fetchall()
    for (ex_raw,) in rows:
        ex = clean_english_only_example(str(ex_raw))
        if ex:
            return ex, ''

    # 3. Clean bilingual example from anhviet109k as last fallback
    av = av_map.get(word)
    if av and av['exs']:
        for _, en_raw, vi_raw in av['exs']:
            pair = clean_bilingual_example(word, en_raw, vi_raw)
            if pair:
                return pair

    return '', ''


def load_frequency_ranks() -> dict[str, int]:
    """Load 0-based English word frequency ranks from hermitdave/FrequencyWords en_50k.txt."""
    path = CACHE_DIR / 'en_50k.txt'
    ranks: dict[str, int] = {}
    if not path.exists():
        return ranks
    for idx, line in enumerate(path.read_text(encoding='utf-8', errors='replace').splitlines()):
        parts = line.strip().split()
        if parts:
            w = parts[0].lower()
            if w not in ranks:
                ranks[w] = idx
    return ranks


def load_overlay_json(filename: str) -> dict[str, Any]:
    path = DATA_DIR / filename
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding='utf-8'))


def slugify_word(word: str) -> str:
    """Exact mirror of src/data/decks.ts slugifyWord()."""
    s = str(word or '').lower().strip()
    s = re.sub(r"['’‘]", '', s)
    s = re.sub(r'[^a-z0-9]+', '-', s)
    return s.strip('-')


def build_oxford_card_id(word: str, fallback_idx: int = 0) -> str:
    slug = slugify_word(word) or f'word-{fallback_idx}'
    return f'ox3k:{slug}'


def load_baseline_card_ids() -> set[str]:
    """Load baseline ox3k:* cardIds from git main:src/data/oxford3000.json to guarantee 100% ID preservation."""
    try:
        raw = subprocess.check_output(
            ['git', 'show', 'main:src/data/oxford3000.json'],
            cwd=REPO_ROOT,
            text=True,
            encoding='utf-8',
        )
        rows = json.loads(raw)
        return {build_oxford_card_id(r[0], i) for i, r in enumerate(rows)}
    except Exception:
        return set()


def cefr_sublevel_rank(word: str, level: str, tyy_map: dict[str, list[dict[str, Any]]]) -> int:
    """Distinguish A1 (0) vs A2 (1) within 'a1-a2', followed by B1 (2) and B2 (3)."""
    if level == 'a1-a2':
        tyy_e = pick_tyypgzl_entry(word.lower().strip(), tyy_map)
        raw_lv = str(tyy_e.get('level', '')).strip().upper() if tyy_e else ''
        return 0 if raw_lv == 'A1' else 1
    if level == 'b1':
        return 2
    return 3


def word_freq_rank(word: str, freq_ranks: dict[str, int]) -> int:
    wl = word.lower().strip()
    if wl in freq_ranks:
        return freq_ranks[wl]
    uk = US_TO_UK.get(wl)
    if uk and uk in freq_ranks:
        return freq_ranks[uk]
    # For multi-word phrases, average token ranks
    parts = [p for p in re.split(r'[\s-]+', wl) if p]
    if len(parts) > 1:
        part_ranks = [freq_ranks.get(p, 60_000) for p in parts]
        return sum(part_ranks) // len(part_ranks) + 5_000
    return 999_999


def anti_interference_reorder(entries: list[list[str]], window: int = 20) -> list[list[str]]:
    """Locally reorder within a small frequency window to prevent alphabetical/prefix clustering."""
    pool = list(entries)
    result: list[list[str]] = []
    while pool:
        if not result:
            result.append(pool.pop(0))
            continue
        prev_w = result[-1][0].lower().strip()
        prev_p2 = prev_w[:2]
        prev_c1 = prev_w[:1]
        prev2_c1 = result[-2][0].lower().strip()[:1] if len(result) >= 2 else ''

        limit = min(window, len(pool))
        chosen_idx = 0
        for i in range(limit):
            cand_w = pool[i][0].lower().strip()
            cand_p2 = cand_w[:2]
            cand_c1 = cand_w[:1]
            # Avoid same 2-letter prefix back-to-back and avoid 3 consecutive same-first-letter words
            if cand_p2 != prev_p2 and not (cand_c1 == prev_c1 and cand_c1 == prev2_c1):
                chosen_idx = i
                break
        result.append(pool.pop(chosen_idx))
    return result


def quality_gate(
    entries: list[list[str]],
    original_words: set[str],
    baseline_card_ids: set[str] | None = None,
) -> None:
    errors: list[str] = []
    if len(entries) < 3400:
        errors.append(f'Expected >= 3400 entries, got {len(entries)}')

    seen: set[str] = set()
    seen_ids: set[str] = set()
    missing_orig = set(original_words)
    for idx, row in enumerate(entries):
        if len(row) != 7:
            errors.append(f'Row {idx} length != 7: {row}')
            continue
        word, pos, ipa, meaning, ex_en, ex_vi, level = row
        key = word.lower().strip()
        if key in seen:
            errors.append(f'Duplicate word: {word}')
        seen.add(key)
        missing_orig.discard(key)

        cid = build_oxford_card_id(word, idx)
        if cid in seen_ids:
            errors.append(f'Duplicate cardId: {cid} ({word})')
        seen_ids.add(cid)

        if not pos or pos == 'word':
            errors.append(f'Invalid pos for {word!r}: {pos!r}')
        if not re.match(r'^/.+/$', ipa):
            errors.append(f'Invalid IPA for {word!r}: {ipa!r}')
        if not meaning or re.search(r'dạng từ thông dụng|chạm sửa|#\d+', meaning, re.IGNORECASE):
            errors.append(f'Bad/placeholder meaning for {word!r}: {meaning!r}')
        if ';' in meaning:
            errors.append(f'Meaning contains semicolon for {word!r}: {meaning!r}')
        if meaning.count(',') >= 4:
            errors.append(f'Meaning has >= 4 commas for {word!r}: {meaning!r}')
        if len(meaning) > 75:
            errors.append(f'Meaning too long ({len(meaning)} chars) for {word!r}: {meaning!r}')
        if any(bad in meaning.lower() for bad in OCR_BAD_SUBSTRS):
            errors.append(f'OCR/junk meaning for {word!r}: {meaning!r}')
        if not ex_en or not ex_en.isascii() or '_' in ex_en:
            errors.append(f'Bad exampleEn for {word!r}: {ex_en!r}')
        if any(t in ex_en.lower() for t in LEGACY_TEMPLATES_EN):
            errors.append(f'Legacy template exampleEn for {word!r}: {ex_en!r}')
        if not ex_vi or not ex_vi.strip():
            errors.append(f'Missing exampleVi for {word!r}')
        if ex_vi and any(t in ex_vi.lower() for t in LEGACY_TEMPLATES_VI):
            errors.append(f'Legacy template exampleVi for {word!r}: {ex_vi!r}')
        if level not in ('a1-a2', 'b1', 'b2'):
            errors.append(f'Invalid level for {word!r}: {level!r}')

    if missing_orig:
        errors.append(f'Missing {len(missing_orig)} original curated words: {sorted(missing_orig)[:15]}')

    if baseline_card_ids:
        lost_ids = baseline_card_ids - seen_ids
        if lost_ids:
            errors.append(f'Lost {len(lost_ids)} baseline cardIds: {sorted(lost_ids)[:15]}')

    if errors:
        print(f'\n[QUALITY GATE FAILED] {len(errors)} errors:')
        for e in errors[:40]:
            print('  -', e)
        sys.exit(1)

    print('\n[QUALITY GATE PASSED]')


def main() -> None:
    download_sources()

    base_entries, ext_entries = load_original_curated()
    original_words = {e['word'].lower().strip() for e in base_entries + ext_entries}
    print(f'Original curated: base={len(base_entries)}, ext={len(ext_entries)}, total={len(original_words)}')

    chenka_words = [
        w.strip().lower()
        for w in (CACHE_DIR / 'chenka_oxford_3000_words.txt').read_text(encoding='utf-8').splitlines()
        if w.strip() and w.strip().lower() != 'sublist'
    ]
    all_target_words = set(original_words) | set(chenka_words)

    tyy_map = load_tyypgzl()
    dniz_map = load_dnizfor()
    av_map = parse_anhviet109k(all_target_words)
    freq_ranks = load_frequency_ranks()
    example_fixes = load_overlay_json('oxford3000_example_fixes.json')
    meaning_clean = load_overlay_json('oxford3000_meaning_clean.json')
    example_vi_map = load_overlay_json('oxford3000_example_vi.json')
    baseline_card_ids = load_baseline_card_ids()
    conn = sqlite3.connect(str(CACHE_DIR / 'skypedia_en_vi.db'))
    cur = conn.cursor()

    final_entries: list[list[str]] = []
    used: set[str] = set()

    # 1. Keep 30 BASE_SAMPLES completely verbatim
    for e in base_entries:
        key = e['word'].lower().strip()
        used.add(key)
        final_entries.append([
            e['word'], e['pos'], e['ipa'], e['meaning'], e['exampleEn'], e['exampleVi'], e['level']
        ])

    # 2. Keep 1,073 EXTENDED_ENTRIES exact word/pos/meaning/level, upgrading IPA & examples
    missing_examples: list[str] = []
    missing_ipa: list[str] = []
    missing_meaning: list[str] = []

    for e in ext_entries:
        key = e['word'].lower().strip()
        used.add(key)
        ov = MANUAL_OVERRIDES.get(key)
        ipa = (ov[1] if ov and ov[1] else None) or pick_ipa(key, tyy_map, cur)
        ex_en, ex_vi = '', ''
        if ov and ov[3]:
            ex_en, ex_vi = ov[3], ov[4] or ''
        else:
            ex_en, ex_vi = pick_examples(key, tyy_map, cur, av_map)
        if not ipa:
            missing_ipa.append(key)
        if not ex_en:
            missing_examples.append(key)
        final_entries.append([e['word'], e['pos'], ipa, e['meaning'], ex_en, ex_vi, e['level']])

    # 3. Remaining official Oxford 3000 words sorted by CEFR level then alphabetically
    remaining = []
    for w in chenka_words:
        if w in used:
            continue
        used.add(w)
        tyy_e = pick_tyypgzl_entry(w, tyy_map)
        ov = MANUAL_OVERRIDES.get(w)
        raw_lv = (ov[5] if ov and ov[5] else None) or (str(tyy_e.get('level', 'B2')) if tyy_e else 'B2')
        rank = {'a1-a2': 0, 'b1': 2, 'b2': 3}.get(raw_lv, level_sort_rank(raw_lv))
        remaining.append((rank, w, tyy_e))

    remaining.sort(key=lambda x: (x[0], x[1]))

    for _, w, tyy_e in remaining:
        ov = MANUAL_OVERRIDES.get(w)
        display_word = DISPLAY_CASE_MAP.get(w, w)
        raw_pos = str(tyy_e.get('type', 'noun')).strip().lower() if tyy_e else 'noun'
        pos = (ov[0] if ov and ov[0] else None) or POS_MAP.get(raw_pos, 'noun')
        level = (ov[5] if ov and ov[5] else None) or normalize_level(str(tyy_e.get('level', 'B2')) if tyy_e else 'B2')
        ipa = (ov[1] if ov and ov[1] else None) or pick_ipa(w, tyy_map, cur)
        meaning = (ov[2] if ov and ov[2] else None) or pick_meaning(w, pos, cur, dniz_map, av_map)
        if ov and ov[3]:
            ex_en, ex_vi = ov[3], ov[4] or ''
        else:
            ex_en, ex_vi = pick_examples(w, tyy_map, cur, av_map)

        if not ipa:
            missing_ipa.append(w)
        if not meaning:
            missing_meaning.append(w)
        if not ex_en:
            missing_examples.append(w)

        final_entries.append([display_word, pos, ipa, meaning, ex_en, ex_vi, level])

    conn.close()

    # Apply committed reproducible overlays (example fixes, clean meanings, Vietnamese example translations)
    for row in final_entries:
        key = row[0].lower().strip()
        if key in meaning_clean and meaning_clean[key]:
            row[3] = str(meaning_clean[key]).strip()
        if key in example_fixes:
            fix = example_fixes[key]
            row[4] = str(fix['exampleEn']).strip()
            row[5] = str(fix['exampleVi']).strip()
        elif not row[5].strip() and key in example_vi_map:
            row[5] = str(example_vi_map[key]).strip()

    # Reorder defaultOrder by CEFR sublevel (A1 -> A2 -> B1 -> B2) + real-world frequency + anti-interference
    # (NEVER changes word or cardId ox3k:<slug>)
    tiers: dict[int, list[list[str]]] = {0: [], 1: [], 2: [], 3: []}
    for row in final_entries:
        tier = cefr_sublevel_rank(row[0], row[6], tyy_map)
        tiers[tier].append(row)

    ordered_entries: list[list[str]] = []
    for tier in (0, 1, 2, 3):
        tier_rows = tiers[tier]
        tier_rows.sort(key=lambda r: (word_freq_rank(r[0], freq_ranks), r[0].lower()))
        ordered_entries.extend(anti_interference_reorder(tier_rows, window=20))

    final_entries = ordered_entries

    print(f'Total built: {len(final_entries)}')
    print(f'Missing IPA ({len(missing_ipa)}): {missing_ipa[:40]}')
    print(f'Missing meaning ({len(missing_meaning)}): {missing_meaning[:60]}')
    print(f'Missing exampleEn ({len(missing_examples)}): {missing_examples[:60]}')

    if missing_ipa or missing_meaning or missing_examples:
        OUTPUT_PATH.write_text(
            json.dumps(final_entries, ensure_ascii=False, separators=(',', ':')),
            encoding='utf-8',
        )
        print(f'Wrote draft to {OUTPUT_PATH} for inspection.')

    quality_gate(final_entries, original_words, baseline_card_ids)

    OUTPUT_PATH.write_text(
        json.dumps(final_entries, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )
    size_kb = OUTPUT_PATH.stat().st_size / 1024
    print(f'Wrote {OUTPUT_PATH} ({size_kb:.1f} KB)')

    # Stats
    levels: dict[str, int] = {}
    bilingual = 0
    letters: dict[str, int] = {}
    for row in final_entries:
        levels[row[6]] = levels.get(row[6], 0) + 1
        if row[5]:
            bilingual += 1
        ch = row[0][0].lower()
        letters[ch] = letters.get(ch, 0) + 1

    print('Levels:', levels)
    print(f'Bilingual examples: {bilingual}/{len(final_entries)}')
    print('Letters:', dict(sorted(letters.items())))
    print('\nSample entries across dataset:')
    step = max(1, len(final_entries) // 20)
    for idx in range(0, len(final_entries), step):
        print(f'  [{idx:4d}] {final_entries[idx]}')


if __name__ == '__main__':
    main()
