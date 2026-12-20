package expo.modules.printqdocumentscanner

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.Serializable

class ScanOptions : Record {
  @Field var pageLimit: Int = 50
  @Field var galleryImportAllowed: Boolean = true
}

/** Launch request; the scanner's IntentSender is kept on the module (it is not Serializable). */
internal class ScanRequest : Serializable

internal sealed class ScanOutcome {
  class Success(val pages: List<String>, val pdfUri: String?, val pageCount: Int) : ScanOutcome()
  object Canceled : ScanOutcome()
  object Failed : ScanOutcome()
}

class DocumentScannerModule : Module() {
  private lateinit var scanLauncher: AppContextActivityResultLauncher<ScanRequest, ScanOutcome>
  private var pendingSender: IntentSender? = null

  override fun definition() = ModuleDefinition {
    Name("PrintqDocumentScanner")

    AsyncFunction("scanAsync") Coroutine { options: ScanOptions ->
      val activity = appContext.currentActivity
        ?: throw CodedException("ERR_NO_ACTIVITY", "The app is not in the foreground.", null)

      val scannerOptions = GmsDocumentScannerOptions.Builder()
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .setGalleryImportAllowed(options.galleryImportAllowed)
        .setPageLimit(options.pageLimit.coerceIn(1, 100))
        .setResultFormats(
          GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
          GmsDocumentScannerOptions.RESULT_FORMAT_PDF
        )
        .build()

      // Fails when Google Play services or the scanner module is not available.
      val sender = try {
        withContext(Dispatchers.IO) {
          Tasks.await(GmsDocumentScanning.getClient(scannerOptions).getStartScanIntent(activity))
        }
      } catch (e: Exception) {
        throw CodedException("ERR_SCANNER_UNAVAILABLE", e.message ?: "Document scanner unavailable.", e)
      }

      pendingSender = sender
      val outcome = try {
        scanLauncher.launch(ScanRequest())
      } finally {
        pendingSender = null
      }

      when (outcome) {
        is ScanOutcome.Success -> mapOf(
          "canceled" to false,
          "pages" to outcome.pages,
          "pdfUri" to outcome.pdfUri,
          "pageCount" to outcome.pageCount
        )
        ScanOutcome.Canceled -> mapOf("canceled" to true)
        ScanOutcome.Failed -> throw CodedException("ERR_SCAN_FAILED", "The scan could not be completed.", null)
      }
    }

    RegisterActivityContracts {
      scanLauncher = registerForActivityResult(ScanContract { pendingSender })
    }
  }
}

internal class ScanContract(
  private val sender: () -> IntentSender?
) : AppContextActivityResultContract<ScanRequest, ScanOutcome> {
  override fun createIntent(context: Context, input: ScanRequest): Intent {
    val intentSender = requireNotNull(sender()) { "No pending document scan." }
    return StartIntentSenderForResult().createIntent(context, IntentSenderRequest.Builder(intentSender).build())
  }

  override fun parseResult(input: ScanRequest, resultCode: Int, intent: Intent?): ScanOutcome {
    if (resultCode == Activity.RESULT_CANCELED) return ScanOutcome.Canceled
    if (resultCode != Activity.RESULT_OK) return ScanOutcome.Failed
    val result = GmsDocumentScanningResult.fromActivityResultIntent(intent) ?: return ScanOutcome.Failed
    val pages = result.pages?.map { it.imageUri.toString() } ?: emptyList()
    val pdf = result.pdf
    return ScanOutcome.Success(pages, pdf?.uri?.toString(), pdf?.pageCount ?: pages.size)
  }
}
