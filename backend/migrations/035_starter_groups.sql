-- Replace only the untouched 002 demo on first boot. Never rewrite an installed
-- workspace, even if it still uses the original IDs. 002 stays checksum-stable.
DO $seed$
DECLARE
    fingerprint text;
    category jsonb;
    gid uuid;
    -- Frozen snapshot of starterGroups.json without aliases (client lookup only).
    catalog constant jsonb := $catalog$
[
  {"name":"AI 首页","icon":"home","search":true,"sites":[
    {"id":"chatgpt","name":"ChatGPT","url":"https://chatgpt.com/"},
    {"id":"deepseek","name":"DeepSeek","url":"https://chat.deepseek.com/"},
    {"id":"claude","name":"Claude","url":"https://claude.ai/"},
    {"id":"kimi","name":"Kimi","url":"https://www.kimi.com/"},
    {"id":"gemini","name":"Gemini","url":"https://gemini.google.com/"},
    {"id":"qwen","name":"千问","url":"https://www.qianwen.com/"},
    {"id":"perplexity","name":"Perplexity","url":"https://www.perplexity.ai/"},
    {"id":"doubao","name":"豆包","url":"https://www.doubao.com/chat/"}
  ]},
  {"name":"技术论坛","icon":"message","search":false,"sites":[
    {"id":"juejin","name":"稀土掘金","url":"https://juejin.cn/"},
    {"id":"v2ex","name":"V2EX","url":"https://www.v2ex.com/"},
    {"id":"csdn","name":"CSDN","url":"https://www.csdn.net/"},
    {"id":"zhihu","name":"知乎","url":"https://www.zhihu.com/"},
    {"id":"stackoverflow","name":"Stack Overflow","url":"https://stackoverflow.com/"},
    {"id":"devto","name":"DEV","url":"https://dev.to/"},
    {"id":"reddit","name":"Reddit","url":"https://www.reddit.com/"},
    {"id":"medium","name":"Medium","url":"https://medium.com/"}
  ]},
  {"name":"常用工具","icon":"tool","search":false,"sites":[
    {"id":"baidu","name":"百度","url":"https://www.baidu.com/"},
    {"id":"google","name":"Google","url":"https://www.google.com/"},
    {"id":"deepl","name":"DeepL","url":"https://www.deepl.com/translator"},
    {"id":"ilovepdf","name":"iLovePDF","url":"https://www.ilovepdf.com/zh-cn"},
    {"id":"excalidraw","name":"Excalidraw","url":"https://excalidraw.com/"},
    {"id":"photopea","name":"Photopea","url":"https://www.photopea.com/"},
    {"id":"aliyun","name":"阿里云","url":"https://www.aliyun.com/"},
    {"id":"tencentcloud","name":"腾讯云","url":"https://cloud.tencent.com/"}
  ]},
  {"name":"影音娱乐","icon":"play","search":false,"sites":[
    {"id":"bilibili","name":"哔哩哔哩","url":"https://www.bilibili.com/"},
    {"id":"netease","name":"网易云音乐","url":"https://music.163.com/"},
    {"id":"douban","name":"豆瓣","url":"https://www.douban.com/"},
    {"id":"xiaohongshu","name":"小红书","url":"https://www.xiaohongshu.com/"},
    {"id":"youtube","name":"YouTube","url":"https://www.youtube.com/"},
    {"id":"spotify","name":"Spotify","url":"https://open.spotify.com/"},
    {"id":"netflix","name":"Netflix","url":"https://www.netflix.com/"},
    {"id":"twitch","name":"Twitch","url":"https://www.twitch.tv/"}
  ]},
  {"name":"开发资源","icon":"code","search":false,"sites":[
    {"id":"github","name":"GitHub","url":"https://github.com/"},
    {"id":"gitee","name":"Gitee","url":"https://gitee.com/"},
    {"id":"gitlab","name":"GitLab","url":"https://gitlab.com/"},
    {"id":"docker","name":"Docker Hub","url":"https://hub.docker.com/"},
    {"id":"mdn","name":"MDN","url":"https://developer.mozilla.org/zh-CN/"},
    {"id":"npm","name":"npm","url":"https://www.npmjs.com/"},
    {"id":"pypi","name":"PyPI","url":"https://pypi.org/"},
    {"id":"figma","name":"Figma","url":"https://www.figma.com/"}
  ]}
]
$catalog$::jsonb;
BEGIN
    IF EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM folder_items) OR
        (SELECT count(*) FROM groups) <> 5 OR
        (SELECT count(*) FROM icons) <> 33 OR
        (SELECT count(*) FROM widgets) <> 9
    THEN
        RETURN;
    END IF;

    -- Include every persisted field except timestamps and the random IDs.
    -- Any change to a URL, layout, name, sharing rule, widget etc. skips seeding.
    SELECT encode(sha256(convert_to(jsonb_build_array(
        (SELECT jsonb_agg(to_jsonb(g) - '{created_at,updated_at}'::text[] ORDER BY id) FROM groups g),
        (SELECT jsonb_agg(to_jsonb(i) - '{id,created_at,updated_at}'::text[] ORDER BY group_id,sort_order) FROM icons i),
        (SELECT jsonb_agg(to_jsonb(w) - '{id,created_at,updated_at}'::text[] ORDER BY group_id,sort_order) FROM widgets w)
    )::text,'UTF8')), 'hex') INTO fingerprint;
    IF fingerprint IS DISTINCT FROM 'b741005dee598e659133e70505a7d77c37e5a2c549c892761f2c0bbb6cd58839' THEN
        RETURN;
    END IF;

    FOR category, gid IN
        SELECT c.value, g.id
        FROM jsonb_array_elements(catalog) WITH ORDINALITY AS c(value, n)
        JOIN groups g ON g.sort_order = c.n - 1
    LOOP
        UPDATE groups SET name = category->>'name', icon = category->>'icon', pushed = true
        WHERE id = gid;
        DELETE FROM icons WHERE group_id = gid;
        DELETE FROM widgets WHERE group_id = gid;
        INSERT INTO icons (group_id, name, url, image_url, sort_order)
        SELECT gid, s.value->>'name', s.value->>'url', '/brands/' || (s.value->>'id') || '.svg', s.n - 1
        FROM jsonb_array_elements(category->'sites') WITH ORDINALITY AS s(value, n);
        IF (category->>'search')::boolean THEN
            INSERT INTO widgets (group_id, widget_type, w_span, w_row, sort_order)
            VALUES (gid, 'search', 1, 1, -1);
        END IF;
    END LOOP;
END
$seed$;
