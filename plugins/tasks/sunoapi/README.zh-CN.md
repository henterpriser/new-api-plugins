---
locale: zh-CN
---
# SunoAPI

通过你部署的 [SunoAPI](https://github.com/Suno-API/Suno-API) 服务生成歌曲、歌词并导入音频。

## 渠道设置

- 渠道类型选 SunoAPI (36)。
- 密钥填你的 SunoAPI 服务要求的访问密钥，插件会以 Bearer 令牌的形式发送。
- API 地址填 SunoAPI 服务的地址。这个渠道类型没有默认地址。
- 如果上游是另一台 New API 网关，渠道类型选 New API (60)，填写该网关的地址和它的令牌。上游网关也需要安装 SunoAPI 插件。

## 模型与接口

| 接口 | 用途 | 模型 |
| --- | --- | --- |
| `POST /suno/submit/music` | 根据描述或你写好的歌词生成歌曲。 | `suno_music` |
| `POST /suno/submit/lyrics` | 根据提示词生成歌词。 | `suno_lyrics` |
| `POST /suno/uploads/audio` | 导入上游可公开访问的 HTTPS 音频 URL，返回异步上传任务 ID。 | `suno_uploads` |
| `POST /v1/responses` | 通过 Responses API 生成歌曲或歌词，支持流式、同步和后台调用。 | `suno_music`、`suno_lyrics` |

通过 `GET /suno/fetch/{task_id}` 查询单个任务，或用 `POST /suno/fetch` 和 `{"ids":[...]}` 批量查询。上传任务成功后会在结果中返回 `clipId`。将该网关任务 ID 作为 `continue_from_task_id`，并设置 `task: "upload_extend"`，即可续写；网关会验证任务归属并解析 `clipId`。续写可能返回两首歌。

音频 URL 必须能被上游公开访问。网关只会把 URL 转发给 Suno，不会下载文件。`name` 为必填描述；`timeout` 可选，默认 90 秒，范围为 1–300 秒。

## 计费

歌曲和歌词请求分别预扣 2 和 1 个 `clips`，完成后按上游实际返回条数结算。音频导入单独按 `uploads` 计费：任务成功后结算 1 个上传单位。请在 `suno_uploads` 模型配置上传单价；失败的上传不会按成功上传结算。

## 示例：导入并续写音频

```bash
# 导入一个上游可以公开访问的音频文件
curl https://your-gateway.example/suno/uploads/audio \
  -H "Authorization: Bearer ***" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://media.example.com/reference.mp3","name":"参考音频","timeout":90}'
```

返回的 `data` 是网关任务 ID。等任务状态变为 `SUCCESS` 后，使用同一个网关任务 ID 续写：

```bash
curl https://your-gateway.example/suno/submit/music \
  -H "Authorization: Bearer ***" \
  -H "Content-Type: application/json" \
  -d '{"task":"upload_extend","continue_from_task_id":"task_...","continue_at":18,"mv":"chirp-v6","prompt":"Continue with a new instrumental section","title":"续写","tags":"ambient electronic","make_instrumental":true}'
```

网关会从该账号已完成的上传任务中解析 clip ID，客户端无需复制或编造上游 ID。

## 翻唱人声录音

要根据人声录音生成一首新歌，请使用 ACE 翻唱模式。OpenLux 支持直接把公开音频 URL 放入 `cover_clip_id`，无需先创建上传任务。这会生成新的翻唱歌曲，不是从指定时间点续写。

```bash
export CYNO_API_KEY='***'
python3 examples/suno_upload_example.py 'https://media.example.com/my-voice.mp3' \
  --mode cover --prompt 'Soulful pop, warm piano, expressive lead vocal' --vocals
```

示例会设置 `mv: "acemusic-v1.1"`，并将该 URL 作为 `cover_clip_id`。ACE 定价与其他模型不同，也可能因渠道而异，生成前请检查已配置价格。

请在同一兼容渠道启用 `suno_uploads` 和 `suno_music`。此接口只支持 URL 导入，不接受 multipart 文件上传。

翻唱和续写示例见 [Python 示例](../../../examples/suno_upload_example.py)。通过 `python3 -m pip install requests` 安装依赖。

## 示例

```bash
curl https://your-gateway.example.com/suno/submit/music \
  -H "Authorization: Bearer sk-..." \
  -H "Content-Type: application/json" \
  -d '{"gpt_description_prompt": "A cheerful acoustic song about a cat cafe on a rainy afternoon"}'
```

返回的 `data` 就是任务 ID。轮询该任务，直到状态变为 `SUCCESS`：

```bash
curl https://your-gateway.example.com/suno/fetch/{task_id} \
  -H "Authorization: Bearer sk-..."
```

## 限制

- 歌曲请求不带 `mv` 时使用 `chirp-v3-0`。不带 `make_instrumental` 时生成带人声的歌曲。
- 歌词请求必须带 `prompt`。
- 在 `/v1/responses` 上，`metadata` 里的字段会作为请求字段传给 SunoAPI。
