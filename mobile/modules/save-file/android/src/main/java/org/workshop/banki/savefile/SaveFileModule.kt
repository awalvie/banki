package org.workshop.banki.savefile

import android.app.Activity
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.Serializable
import java.util.zip.CRC32

/** What the save dialog is asked for. */
data class NewDocument(val name: String) : Serializable

/** Android's save dialog (`ACTION_CREATE_DOCUMENT`): the URI of the new file, or null when the user closed it. */
class CreateDocument : AppContextActivityResultContract<NewDocument, String?> {
  override fun createIntent(context: Context, input: NewDocument): Intent =
    Intent(Intent.ACTION_CREATE_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      // A type the phone knows would let it add its own ending to the name.
      .setType("application/octet-stream")
      .putExtra(Intent.EXTRA_TITLE, input.name)

  override fun parseResult(input: NewDocument, resultCode: Int, intent: Intent?): String? =
    if (resultCode == Activity.RESULT_OK) intent?.data?.toString() else null
}

class SaveFailedException(cause: Throwable) : CodedException("The file was not saved: ${cause.message}", cause)

/**
 * Saves a file of the app where the user says, and only reports success when the bytes are there.
 * No Expo module has `ACTION_CREATE_DOCUMENT`, so banki has this small one.
 */
class SaveFileModule : Module() {
  private lateinit var createDocument: AppContextActivityResultLauncher<NewDocument, String?>

  override fun definition() = ModuleDefinition {
    Name("SaveFile")

    RegisterActivityContracts {
      createDocument = registerForActivityResult(CreateDocument())
    }

    // `from` is a file URI of the app. Gives false when the user closed the dialog: nothing was made.
    AsyncFunction("saveAsync") Coroutine { from: String, name: String ->
      val target = createDocument.launch(NewDocument(name))
      if (target != null) {
        val resolver = appContext.reactContext?.contentResolver ?: throw Exceptions.ReactContextLost()
        withContext(Dispatchers.IO) { copy(resolver, File(requireNotNull(Uri.parse(from).path)), Uri.parse(target)) }
      }
      target != null
    }
  }

  /** Writes the file, reads it back and compares. A file that did not come out whole is deleted. */
  private fun copy(resolver: ContentResolver, source: File, target: Uri) {
    try {
      // "wt" cuts an old file off first, so no tail of it is left.
      requireNotNull(resolver.openOutputStream(target, "wt")).use { out -> source.inputStream().use { it.copyTo(out) } }
      val saved = requireNotNull(resolver.openInputStream(target)).use(::checksum)
      if (saved != source.inputStream().use(::checksum)) throw IOException("The saved file differs from the one written.")
    } catch (e: Exception) {
      // Not every place lets a file be deleted. The failure is reported either way.
      runCatching { DocumentsContract.deleteDocument(resolver, target) }
      throw SaveFailedException(e)
    }
  }

  /** The length and the CRC of a stream. */
  private fun checksum(stream: InputStream): Pair<Long, Long> {
    val crc = CRC32()
    val buffer = ByteArray(64 * 1024)
    var length = 0L
    while (true) {
      val read = stream.read(buffer)
      if (read < 0) return length to crc.value
      crc.update(buffer, 0, read)
      length += read
    }
  }
}
