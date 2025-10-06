import 'dotenv/config';
import {call, identity, spec, last, now, ms} from '@welshman/lib'
import type {SignedEvent, TrustedEvent} from '@welshman/util'
import {PROFILE, RELAYS, HANDLER_INFORMATION, normalizeRelayUrl, makeEvent, getTagValue, displayRelayUrl, DVM_REQUEST_PUBLISH_SCHEDULE} from '@welshman/util'
import {Nip01Signer, decrypt} from '@welshman/signer'
import {request, publish, PublishStatus} from '@welshman/net'
import {mkdir, writeFile, unlink, readdir, readFile} from 'fs/promises'
import {join} from 'path'

// Utils

const fromCsv = (s: string) => (s || "").split(",").filter(identity)

// Environment

if (!process.env.DVM_SECRET) {
  throw new Error("DVM_SECRET is a required env variable")
}

if (!process.env.DVM_NAME) {
  throw new Error("DVM_NAME is a required env variable")
}

if (!process.env.DVM_ABOUT) {
  throw new Error("DVM_ABOUT  is a required env variable")
}

if (!process.env.DVM_PICTURE) {
  throw new Error("DVM_PICTURE is a required env variable")
}

if (!process.env.INDEXER_RELAYS) {
  throw new Error("INDEXER_RELAYS is a required env variable")
}

if (!process.env.DVM_RELAYS) {
  throw new Error("DVM_RELAYS is a required env variable")
}

const signer = Nip01Signer.fromSecret(process.env.DVM_SECRET)
const DVM_NAME = process.env.DVM_NAME
const DVM_ABOUT = process.env.DVM_ABOUT
const DVM_PICTURE = process.env.DVM_PICTURE
const DVM_RELAYS = fromCsv(process.env.DVM_RELAYS).map(normalizeRelayUrl)
const INDEXER_RELAYS = fromCsv(process.env.INDEXER_RELAYS).map(normalizeRelayUrl)

// Main functions

const publishRelays = async () => {
  console.log("Publishing relay selections...")

  await publish({
    relays: [...INDEXER_RELAYS, ...DVM_RELAYS],
    event: await signer.sign(
      makeEvent(RELAYS, {
        tags: DVM_RELAYS.map(r => ["r", r]),
      }),
    ),
  })
}

const publishProfile = async () => {
  console.log("Publishing kind 0 profile...")

  await publish({
    relays: [...INDEXER_RELAYS, ...DVM_RELAYS],
    event: await signer.sign(
      makeEvent(PROFILE, {
        content: JSON.stringify({
          name: DVM_NAME,
          about: DVM_ABOUT,
          picture: DVM_PICTURE,
        }),
      }),
    ),
  })
}

const publishHandler = async () => {
  console.log("Publishing DVM handler information...")

  await publish({
    relays: [...INDEXER_RELAYS, ...DVM_RELAYS],
    event: await signer.sign(
      makeEvent(HANDLER_INFORMATION, {
        content: JSON.stringify({
          name: DVM_NAME,
          about: DVM_ABOUT,
          picture: DVM_PICTURE,
        }),
        tags: [
          ["d", "coracle-shipyard"],
          ["k", String(DVM_REQUEST_PUBLISH_SCHEDULE)],
        ],
      }),
    ),
  })
}

type Payload = {
  id: string
  pubkey: string,
  event: SignedEvent
  relays: string[]
}

const savePayload = async (payload: Payload) => {
  await writeFile(join('data', `${payload.id}.json`), JSON.stringify(payload, null, 2))
}

const schedulePayload = (payload: Payload) => {
  const delay = Math.max(0, ms(payload.event.created_at - now()))

  const send = async () => {
    const result = await publish(payload)

    let info = ""
    let ok = false
    for (const {relay, status} of Object.values(result)) {
      info += `${displayRelayUrl(relay)}: ${last(status.split(":"))} `

      if (status === PublishStatus.Success) {
        ok = true
      }
    }

    await publish({
      relays: DVM_RELAYS,
      event: await signer.sign(
        makeEvent(DVM_REQUEST_PUBLISH_SCHEDULE + 1000, {
          content: await signer.nip44.encrypt(payload.pubkey, JSON.stringify([
            ["sent", "Your note has been sent."],
          ])),
        }),
      )
    })

    await unlink(join('data', `${payload.id}.json`))

    console.log(`Executed payload ${payload.id}: ${info.trim()}`)
  }

  setTimeout(send, delay)
}

const listenForRequests = async () => {
  console.log(`Listening for requests on ${DVM_RELAYS.map(displayRelayUrl).join(', ')}...`)

  await request({
    relays: DVM_RELAYS,
    filters: [{kinds: [DVM_REQUEST_PUBLISH_SCHEDULE], '#p': [await signer.getPubkey()], since: now() - 60}],
    onEvent: async (event: TrustedEvent) => {
      console.log(`Received request: ${event.id}`)

      try {
        const tags = JSON.parse(await decrypt(signer, event.pubkey, event.content))
        const payload = {
          id: event.id,
          pubkey: event.pubkey,
          event: JSON.parse(getTagValue("i", tags)!),
          relays: tags.find(spec(["param", "relays"]))?.slice(2) || DVM_RELAYS,
        }

        await savePayload(payload)
        await schedulePayload(payload)

        publish({
          relays: DVM_RELAYS,
          event: await signer.sign(
            makeEvent(7000, {
              content: await signer.nip44.encrypt(payload.pubkey, JSON.stringify([
                ["scheduled", "Your note has been scheduled."],
              ])),
            }),
          )
        })
        const kind = 7000
      } catch (e) {
        console.log(`Failed to parse request: ${e}`, event)
      }
    },
  })
}

const scheduleSavedRequests = async () => {
  await mkdir('data', {recursive: true})

  const files = await readdir('data')

  for (const file of files) {
    if (file.endsWith('.json')) {
      const content = await readFile(join('data', file), 'utf-8')
      const payload: Payload = JSON.parse(content)

      schedulePayload(payload)
    }
  }
}

call(async function main() {
  console.log(`Running as ${await signer.getPubkey()}`)
  publishRelays()
  publishProfile()
  publishHandler()
  listenForRequests()
  scheduleSavedRequests()
})
