"""Run one Docling pipeline over local files and persist the XML before scoring."""
import argparse
import json
import logging
import os
from pathlib import Path
import re
from threading import Event, Thread
from time import perf_counter

import psutil
import torch
from docling.datamodel.accelerator_options import AcceleratorDevice, AcceleratorOptions
from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions, VlmConvertOptions, VlmPipelineOptions
from docling.datamodel.progress import PageCompletedProgress
from docling.datamodel.vlm_engine_options import TransformersVlmEngineOptions
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling.pipeline.vlm_pipeline import VlmPipeline
from docling_core.types.doc import ImageRefMode


def progress(event):
    if isinstance(event, PageCompletedProgress):
        print(f"Page {event.page_no}: {event.completed_pages}/{event.total_pages} success={event.success}", flush=True)


def peak_device_usage(done, samples):
    while not done.is_set():
        free, total = torch.cuda.mem_get_info()
        samples.append(total - free)
        done.wait(2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("route", choices=["text", "scan", "word", "2b", "500m"])
    parser.add_argument("device", choices=["cpu", "cuda"])
    parser.add_argument("output", type=Path)
    parser.add_argument("inputs", nargs="+", type=Path)
    parser.add_argument("--pages", type=int, help="Convert only N pages")
    parser.add_argument("--first-page", type=int, default=1)
    args = parser.parse_args()
    if args.first_page < 1 or (args.pages is not None and args.pages < 1) or (args.first_page != 1 and args.pages is None):
        parser.error("--first-page and --pages require a positive page range")
    start = perf_counter()
    accelerator = AcceleratorOptions(device=AcceleratorDevice(args.device))
    if args.device == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA unavailable")
    if args.route == "word":
        converter = DocumentConverter(allowed_formats=[InputFormat.DOCX])
    elif args.route in ("text", "scan"):
        options = PdfPipelineOptions(
            accelerator_options=accelerator, do_ocr=args.route == "scan",
        )
        converter = DocumentConverter(
            allowed_formats=[InputFormat.PDF],
            format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)},
        )
    else:
        logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(levelname)s %(message)s")
        logging.getLogger("docling.models.inference_engines.vlm.transformers_engine").setLevel(logging.INFO)
        engine = TransformersVlmEngineOptions(
            device=accelerator.device, load_in_8bit=False, compile_model=False,
        )
        vm = VlmConvertOptions.from_preset(f"granite_docling_v2_{args.route}", engine_options=engine)
        options = VlmPipelineOptions(accelerator_options=accelerator, vlm_options=vm)
        converter = DocumentConverter(
            allowed_formats=[InputFormat.PDF],
            format_options={InputFormat.PDF: PdfFormatOption(pipeline_cls=VlmPipeline, pipeline_options=options)},
        )
    args.output.mkdir(parents=True, exist_ok=True)
    for source in args.inputs:
        begin = perf_counter()
        last_page = args.first_page + args.pages - 1 if args.pages else None
        scope = f"-p{args.first_page}-{last_page}" if last_page else ""
        stem = f"{source.stem}-{args.route}-{args.device}{scope}"
        print(f"Starting {stem}", flush=True)
        samples, done, sampler = [], Event(), None
        if args.device == "cuda":
            torch.cuda.reset_peak_memory_stats()
            sampler = Thread(target=peak_device_usage, args=(done, samples))
            sampler.start()
        process = psutil.Process()
        limits = {"page_range": (args.first_page, last_page)} if last_page else {}
        try:
            result = converter.convert(source, raises_on_error=False, progress_callback=progress, **limits)
        finally:
            done.set()
            if sampler:
                sampler.join()
        inference_seconds = perf_counter() - begin
        raw_dir = args.output / (stem + "-pages")
        raw = [(page.page_no, page.predictions.vlm_response) for page in result.pages]
        raw_versions = set()
        if any(response is not None for _, response in raw):
            raw_dir.mkdir(exist_ok=True)
            for page, response in raw:
                if response is not None:
                    (raw_dir / f"{page:04d}.doclang").write_text(response.text, encoding="utf-8")
                    opening = re.search(r"<doclang(?:\s[^>]*)?>", response.text)
                    version = opening and re.search(r'version=["\']([^"\']+)', opening[0])
                    raw_versions.add(version[1] if version else "unmarked" if opening else "no root")
        path = args.output / (stem + ".doclang")
        result.document.save_as_doclang(
            path, add_named_groups=True, xsize=512, ysize=512,
            image_mode=ImageRefMode.EMBEDDED if args.route == "word" else ImageRefMode.PLACEHOLDER,
        )
        info = {
            "status": result.status.value,
            "pages": len(result.pages),
            "document_pages": len(result.document.pages),
            "errors": [error.model_dump(mode="json") for error in result.errors],
            "inference_seconds": inference_seconds,
            "seconds": perf_counter() - begin,
            "process_seconds": perf_counter() - start,
            "process_peak_working_set": getattr(process.memory_info(), "peak_wset", None),
            "torch_peak_reserved": torch.cuda.max_memory_reserved() if args.device == "cuda" else None,
            "sampled_device_peak_used": max(samples, default=None),
            "raw_doclang_versions": sorted(raw_versions),
            "pid": os.getpid(),
        }
        (args.output / (stem + "-run.json")).write_text(json.dumps(info, indent=2), encoding="utf-8")
        print(f"Finished {stem}: {info['status']}, {info['pages']} pages, {info['seconds']:.2f}s", flush=True)


if __name__ == "__main__":
    main()
