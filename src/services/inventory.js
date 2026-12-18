import { supabase } from './supabase'

const PHOTO_BUCKET = 'inventory-photos'
const DEFAULT_CATEGORIES = ['Livros', 'Equipamentos', 'Móveis', 'Informática', 'Laboratório']

function throwIfError(error) {
  if (error) throw new Error(error.message)
}

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export async function loadInventoryData() {
  const [institutionResult, environmentsResult, categoriesResult, itemsResult, photosResult] =
    await Promise.all([
      supabase.from('institution').select('id, name, responsible, period').order('id').limit(1),
      supabase.from('environments').select('*').order('created_at'),
      supabase.from('categories').select('id, name').eq('archived', false).order('name'),
      supabase.from('inventory_items').select('*').order('created_at', { ascending: false }),
      supabase.from('inventory_photos').select('id, item_id, storage_path').order('created_at'),
    ])

  for (const result of [institutionResult, environmentsResult, categoriesResult, itemsResult, photosResult]) {
    throwIfError(result.error)
  }

  let categories = categoriesResult.data
  if (categories.length === 0) {
    const { data, error } = await supabase
      .from('categories')
      .upsert(DEFAULT_CATEGORIES.map((name) => ({ name })), { onConflict: 'name', ignoreDuplicates: true })
      .select('id, name')
      .order('name')
    throwIfError(error)
    categories = data
  }

  const photosWithUrls = await Promise.all(
    photosResult.data.map(async (photo) => {
      const { data, error } = await supabase.storage
        .from(PHOTO_BUCKET)
        .createSignedUrl(photo.storage_path, 60 * 60 * 24)
      throwIfError(error)
      return { ...photo, url: data.signedUrl }
    }),
  )
  const photosByItem = new Map()
  for (const photo of photosWithUrls) {
    const itemId = Number(photo.item_id)
    if (!photosByItem.has(itemId)) photosByItem.set(itemId, [])
    photosByItem.get(itemId).push(photo)
  }

  return {
    institution: institutionResult.data[0] ?? { name: '', responsible: '', period: '' },
    environments: environmentsResult.data
      .filter((environment) => !environment.archived)
      .map((environment) => ({ ...environment, id: Number(environment.id) })),
    categories: categories.map((category) => category.name),
    categoryRows: categories,
    items: itemsResult.data.filter((item) => !item.archived).map((item) => {
      const photos = photosByItem.get(Number(item.id)) ?? []
      return {
        ...item,
        id: Number(item.id),
        environmentId: item.environment_id === null ? '' : Number(item.environment_id),
        photo: photos[0]?.url ?? '',
        photos,
      }
    }),
  }
}

export async function createEnvironment(environment) {
  const name = trimmed(environment.name)
  if (!name) throw new Error('Informe o nome do ambiente.')
  const { error } = await supabase.from('environments').insert({
    name,
    type: environment.type,
    responsible: trimmed(environment.responsible) || null,
  })
  throwIfError(error)
}

export async function updateEnvironment(id, environment) {
  const name = trimmed(environment.name)
  if (!name) throw new Error('Informe o nome do ambiente.')
  const { error } = await supabase.from('environments').update({
    name,
    type: environment.type,
    responsible: trimmed(environment.responsible) || null,
  }).eq('id', id)
  throwIfError(error)
}

export async function archiveEnvironment(id, actorName, password) {
  const { error } = await supabase.rpc('archive_environment_with_audit', {
    p_id: id,
    p_actor_name: actorName,
    p_password: password,
  })
  throwIfError(error)
}

export async function saveDeletionPassword(password) {
  const { error } = await supabase.rpc('save_deletion_password', { p_password: password })
  throwIfError(error)
}

export async function loadDeletionAudit() {
  const { data, error } = await supabase
    .from('deletion_audit')
    .select('id, actor_id, actor_name, action, target_type, target_id, target_name, created_at')
    .order('created_at', { ascending: false })
  throwIfError(error)
  return data
}

export async function createCategory(value) {
  const name = trimmed(value)
  if (!name) throw new Error('Informe o nome da categoria.')

  const { data: existing, error: findError } = await supabase
    .from('categories')
    .select('id')
    .ilike('name', name)
    .limit(1)
  throwIfError(findError)
  if (existing.length) throw new Error('Essa categoria já está cadastrada.')

  const { error } = await supabase.from('categories').insert({ name })
  if (error?.code === '23505') throw new Error('Essa categoria já está cadastrada.')
  throwIfError(error)
}

export async function setEnvironmentConfirmed(id, confirmed) {
  const { error } = await supabase.from('environments').update({ confirmed }).eq('id', id)
  throwIfError(error)
}

export async function saveInstitution(institution) {
  const { data: existing, error: findError } = await supabase
    .from('institution')
    .select('id')
    .order('id')
    .limit(1)
  throwIfError(findError)

  const name = trimmed(institution.name)
  if (!name) throw new Error('Informe o nome da instituição.')
  const values = {
    name,
    responsible: trimmed(institution.responsible),
    period: trimmed(institution.period),
  }

  const result = existing.length
    ? await supabase.from('institution').update(values).eq('id', existing[0].id)
    : await supabase.from('institution').insert(values)
  throwIfError(result.error)
}

function photoStoragePath(file, itemId, userId) {
  const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'image'
  return `${userId}/${itemId}/${crypto.randomUUID()}.${extension}`
}

async function uploadPhoto(file, itemId, userId) {
  const storagePath = photoStoragePath(file, itemId, userId)
  const { error: uploadError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(storagePath, file, { contentType: file.type, upsert: false })
  throwIfError(uploadError)
  return storagePath
}

async function savePhoto(file, itemId, userId) {
  const storagePath = await uploadPhoto(file, itemId, userId)
  const { error: recordError } = await supabase.from('inventory_photos').insert({
    item_id: itemId,
    storage_path: storagePath,
  })
  if (recordError) {
    const { error: cleanupError } = await supabase.storage.from(PHOTO_BUCKET).remove([storagePath])
    if (cleanupError) {
      throw new Error(`${recordError.message}. Não foi possível remover o arquivo enviado: ${cleanupError.message}`)
    }
    throw new Error(recordError.message)
  }
}

export async function replaceInventoryPhoto(photo, file, itemId, userId) {
  if (!file?.type.startsWith('image/')) throw new Error('Selecione um arquivo de imagem.')
  const newPath = await uploadPhoto(file, itemId, userId)
  const { error: updateError } = await supabase
    .from('inventory_photos')
    .update({ storage_path: newPath })
    .eq('id', photo.id)
    .eq('item_id', itemId)
    .select('id')
    .single()

  if (updateError) {
    const { error: cleanupError } = await supabase.storage.from(PHOTO_BUCKET).remove([newPath])
    if (cleanupError) {
      throw new Error(`${updateError.message}. Não foi possível remover o novo arquivo enviado: ${cleanupError.message}`)
    }
    throw new Error(updateError.message)
  }

  const { error: removeError } = await supabase.storage.from(PHOTO_BUCKET).remove([photo.storage_path])
  if (removeError) {
    return { warning: `A foto foi substituída, mas a imagem anterior não pôde ser removida do Storage: ${removeError.message}` }
  }
  return null
}

export async function saveItem(item, userId) {
  const name = trimmed(item.name)
  if (!name) throw new Error('Informe o nome do material.')
  if (!item.category) throw new Error('Selecione uma categoria.')
  if (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1) {
    throw new Error('A quantidade deve ser um número inteiro maior que zero.')
  }

  const values = {
    name,
    category: item.category,
    environment_id: item.environmentId ? Number(item.environmentId) : null,
    quantity: Number(item.quantity),
    condition: item.condition,
    observations: trimmed(item.observations) || null,
    title: trimmed(item.title) || null,
    author: trimmed(item.author) || null,
    isbn: trimmed(item.isbn) || null,
    unit: trimmed(item.unit) || null,
    batch: trimmed(item.batch) || null,
    expiry_date: item.expiryDate || null,
  }

  const result = item.id
    ? await supabase.from('inventory_items').update(values).eq('id', item.id).select('id').single()
    : await supabase.from('inventory_items').insert(values).select('id').single()
  throwIfError(result.error)

  if (item.photoFile) {
    try {
      await savePhoto(item.photoFile, result.data.id, userId)
    } catch (error) {
      return { warning: `Material salvo, mas a foto não foi enviada: ${error.message}` }
    }
  }
  return null
}

export async function archiveItem(id, actorName, password) {
  const { error } = await supabase.rpc('archive_inventory_item_with_audit', {
    p_id: id,
    p_actor_name: actorName,
    p_password: password,
  })
  throwIfError(error)
}
